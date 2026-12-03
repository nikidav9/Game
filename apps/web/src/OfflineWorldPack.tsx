import {useEffect,useRef,useState} from 'react';
import {createWorldPack,openWorldPack,sealWorldPack,localWorldSummary} from './offline-world-pack.mjs';

type World={version:number;state:object};
type Snapshot=ReturnType<typeof localWorldSummary>;
type Packet=Awaited<ReturnType<typeof createWorldPack>>;
const DB='skilltools-offline-world-copy', STORE='encrypted', KEY='latest';
const metricLabels:Record<string,string>={budget:'Бюджет',trust:'Доверие',visitors:'Гостей',profit:'Прибыль',reputation:'Репутация',users:'Пользователи',defects:'Дефекты',latencyMs:'Задержка',confidence:'Уверенность',revenue:'Выручка',contribution:'Чистый вклад',availability:'Доступность',uptime:'Доступность',orders:'Заказы',cash:'Касса',retention:'Удержание',coverage:'Покрытие',risk:'Риск'};
function request<T>(mode:IDBTransactionMode,run:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onerror=()=>reject(req.error);
    req.onupgradeneeded=()=>{req.result.createObjectStore(STORE)};
    req.onsuccess=()=>{
      const db=req.result;
      try{
        const tx=db.transaction(STORE,mode);
        const response=run(tx.objectStore(STORE));
        tx.oncomplete=()=>{db.close();resolve(response.result)};
        tx.onabort=tx.onerror=()=>{db.close();reject(tx.error)};
      }catch(e){db.close();reject(e)}
    };
  });
}
const load=()=>request<Packet|undefined>('readonly',s=>s.get(KEY));
const save=(data:Packet)=>request('readwrite',s=>s.put(data,KEY));
const clear=()=>request('readwrite',s=>s.delete(KEY));
const err=(e:unknown)=>e instanceof Error?e.message:'Локальный носитель недоступен.';
export default function OfflineWorldPack({world}:{world?:World}){
  const [record,setRecord]=useState<Packet|undefined>(),[snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [phrase,setPhrase]=useState(''),[mode,setMode]=useState<'create'|'open'|null>(null);
  const [pending,setPending]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[remove,setRemove]=useState(false),[feedback,setFeedback]=useState('');
  const keyRef=useRef<CryptoKey|null>(null);
  const [loaded,setLoaded]=useState(false);
  const usable=window.isSecureContext&&'indexedDB' in window&&!!window.crypto?.subtle;
  useEffect(()=>{
    let live=true;
    if(usable)void load().then(r=>{if(live){setLoaded(true);setRecord(r)}}).catch(e=>{if(live)setError(err(e))});
    return()=>{live=false};
  },[usable]);
  function lock(){
    keyRef.current=null;setSnapshot(null);setNote('');setPhrase('');setMode(null);setRemove(false);
  }
  async function perform(){
    if(pending||!mode)return;
    const secret=phrase;setPhrase('');setPending(true);setError('');setFeedback('');setRemove(false);
    try{
      if(mode==='create'&&world){
        const pack=await createWorldPack(world,secret);
        await save(pack);setRecord(pack);lock();setFeedback('Копия сохранена только в этом браузере.');
      }else if(mode==='open'&&record){
        const result=await openWorldPack(record,secret);
        keyRef.current=result.key;setSnapshot(result.snapshot);setNote(result.snapshot.note);setMode(null);
      }
    }catch(e){setError(err(e))}
    finally{setPending(false)}
  }
  async function saveNote(){
    if(!snapshot||!record||!keyRef.current||pending)return;
    setPending(true);setError('');
    try{
      const changed={...snapshot,note};
      const next=await sealWorldPack(changed,keyRef.current,record.salt);await save(next);setRecord(next);setSnapshot(changed);setFeedback('Заметка сохранена в локальной копии.');
    }catch(e){setError(err(e))}
    finally{setPending(false)}
  }
  async function removePack(){
    if(pending)return;
    setPending(true);setError('');
    try{await clear();setRecord(undefined);lock();setFeedback('Локальная копия удалена. Серверный мир не изменился.')}
    catch(e){setError(err(e))}
    finally{setPending(false)}
  }
  if(!usable||(!world&&!record&&!feedback))return null;
  return <section className="panel" aria-label="Локальная копия мира">
    <h2>Локальная копия мира</h2>
    <p>Посмотри последние показатели и подготовь заметку без сети. Сохраняется одна копия в этом браузере, защищённая твоей кодовой фразой. Это не учётная запись и не подтверждённый игровой ход.</p>
    {error&&<p role="alert">{error}</p>}{feedback&&<p role="status">{feedback}</p>}
    {!snapshot&&<div className="actions">
      {world&&<button type="button" className="secondary-button" disabled={pending||!loaded} onClick={()=>{setMode('create');setError('');setPhrase('')}}>{record?'Заменить локальную копию':'Сохранить локальную копию'}</button>}
      {record&&<button type="button" className="secondary-button" disabled={pending} onClick={()=>{setMode('open');setError('');setPhrase('')}}>Открыть локальную копию</button>}
    </div>}
    {mode&&<form onSubmit={e=>{e.preventDefault();void perform()}}>
      {mode==='create'&&record&&<p>Предыдущая копия и её заметка будут заменены.</p>}
      <label className="form-field">Кодовая фраза локальной копии
        <input type="password" autoComplete={mode==='create'?'new-password':'off'} required minLength={12} maxLength={256} value={phrase} onChange={e=>setPhrase(e.target.value)}/>
      </label>
      <p>Не используй пароль от аккаунта. Если забудешь эту фразу, копию можно будет только удалить или заменить.</p>
      <button type="submit" className="gold-button" disabled={pending}>{mode==='create'?'Зашифровать и сохранить':'Открыть копию'}</button> <button type="button" className="secondary-button" disabled={pending} onClick={lock}>Отмена</button>
    </form>}
    {snapshot&&<>
      <h3>{snapshot.title}</h3>
      <p>Глава {snapshot.chapter}, игровой период {snapshot.period}. Снимок версии {snapshot.version} от {new Date(snapshot.savedAt).toLocaleDateString('ru-RU')}.</p>
      <dl className="metric-grid">{Object.entries(snapshot.metrics).map(([m,v])=><div key={m}><dt>{metricLabels[m]??m}</dt><dd>{v}</dd></div>)}</dl>
      <label className="form-field">Офлайн-заметка<textarea value={note} maxLength={1500} onChange={e=>setNote(e.target.value)}/></label>
      <button type="button" className="secondary-button" disabled={pending} onClick={()=>void saveNote()}>Сохранить заметку</button> <button type="button" className="secondary-button" disabled={pending} onClick={lock}>Закрыть копию</button>
    </>}
    {record&&(remove?<p><button type="button" className="secondary-button" disabled={pending} onClick={()=>void removePack()}>Подтвердить удаление копии</button> <button type="button" className="secondary-button" onClick={()=>setRemove(false)}>Отмена</button></p>:<p><button type="button" className="secondary-button" disabled={pending} onClick={()=>setRemove(true)}>Удалить локальную копию</button></p>)}
  </section>;
}
