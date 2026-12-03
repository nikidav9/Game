import {useEffect,useState} from 'react';
type QueueItem={id:string;owner:string;worldId:string;worldName:string;expectedVersion:number;idempotencyKey:string;decision:unknown;createdAt:number};
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
const DB='skilltools-offline-turns';
const STORE='turns';
const eventName='skilltools:queued-turns';

function operation<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onerror=()=>reject(req.error);
    req.onupgradeneeded=()=>{req.result.createObjectStore(STORE,{keyPath:'id'}).createIndex('owner','owner')};
    req.onsuccess=()=>{
      const db=req.result;
      try{
        const tx=db.transaction(STORE,mode);
        const result=run(tx.objectStore(STORE));
        tx.oncomplete=()=>{db.close();resolve(result.result)};
        tx.onabort=tx.onerror=()=>{db.close();reject(tx.error)};
      }catch(e){db.close();reject(e)}
    };
  });
}
export async function queueOfflineTurn(input:Omit<QueueItem,'id'|'createdAt'>){
  if(JSON.stringify(input.decision).length>6000)throw new Error('Решение слишком большое для локальной очереди.');
  await operation('readwrite',s=>s.put({...input,id:input.owner+':'+input.worldId,createdAt:Date.now()}));
  window.dispatchEvent(new Event(eventName));
}
async function remove(id:string){await operation('readwrite',s=>s.delete(id));window.dispatchEvent(new Event(eventName))}
export default function OfflineTurns<T>({owner,api,onSend,onSynced}:{owner:string;api:Api;onSend?:()=>void;onSynced:(world:T)=>void}){
  const [items,setItems]=useState<QueueItem[]>([]);
  const [error,setError]=useState('');
  const [pending,setPending]=useState<string|null>(null);
  useEffect(()=>{
    let cancelled=false;
    const load=()=>void operation<QueueItem[]>('readonly',s=>s.index('owner').getAll(owner,25)).then(rows=>{if(!cancelled)setItems(rows)}).catch(()=>undefined);
    window.addEventListener(eventName,load);load();
    return()=>{cancelled=true;window.removeEventListener(eventName,load)};
  },[owner]);
  async function send(item:QueueItem){
    if(item.owner!==owner||pending)return;
    onSend?.();
    setError('');setPending(item.id);
    try{
      const changed=await api<T>('/worlds/'+item.worldId+'/advance','POST',{decision:item.decision,expectedVersion:item.expectedVersion,idempotencyKey:item.idempotencyKey});
      await remove(item.id);onSynced(changed);
    }catch(e){
      const problem=e as {status?:number;code?:string};
      setError(problem?.code==='WORLD_PAUSED'?'Мир на паузе. Ход остался в очереди; после возобновления проверь задачу и создай новый ход.':
        problem?.status===409?'Мир уже изменился. Решение сохранено локально; проверь актуальную главу и создай новый ход.':
        e instanceof Error?e.message:'Синхронизация не завершилась; решение сохранено.');
    }finally{setPending(null)}
  }
  async function discard(item:QueueItem){
    if(item.owner!==owner||pending)return;
    setError('');
    try{await remove(item.id)}catch{setError('Не удалось удалить локальный ход.')}
  }
  if(!items.length&&!error)return null;
  return <section className="panel" aria-label="Локальные ходы">
    <h2>Локальные ходы</h2><p>Ходы сохраняются на этом устройстве. Сервер проверит решение после твоей отправки; игровой мир не меняется заранее.</p>
    {error&&<p role="alert">{error}</p>}
    <ul>{items.map(item=><li key={item.id}>
      <strong>{item.worldName||'Учебный мир'}</strong> · версия {item.expectedVersion}
      <div className="actions"><button className="gold-button" disabled={pending!==null} onClick={()=>void send(item)}>Отправить ход</button> <button className="secondary-button" disabled={pending!==null} onClick={()=>void discard(item)}>Убрать из очереди</button></div>
    </li>)}</ul>
  </section>;
}
