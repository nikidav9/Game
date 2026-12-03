import {useState} from 'react';
type Snapshot={version:number;period:number;chapter:number|string;createdAt?:string};
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Props<T>={worldId:string;api:Api;onRestored:(world:T)=>void};

export default function CampaignCheckpoints<T>({worldId,api,onRestored}:Props<T>) {
  const [list,setList]=useState<Snapshot[]|null>(null);
  const [selected,setSelected]=useState<number|null>(null);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  async function load() {
    setPending(true);setError('');setSelected(null);
    try {setList(await api<Snapshot[]>('/worlds/'+worldId+'/snapshots'))}
    catch(e){setError(e instanceof Error?e.message:'Не удалось получить контрольные точки.')}
    finally{setPending(false)}
  }
  async function restore() {
    if(selected===null)return;
    setPending(true);setError('');
    try{onRestored(await api<T>('/worlds/'+worldId+'/restore','POST',{version:selected}));setSelected(null)}
    catch(e){setError(e instanceof Error?e.message:'Не удалось создать ответвление.')}
    finally{setPending(false)}
  }
  return <section className="panel">
    <h2>Контрольные точки</h2>
    <p>Попробуй другой путь с прошлого хода. Оригинальный мир и уже полученный результат не изменятся.</p>
    <button className="secondary-button" disabled={pending} onClick={load}>{list===null?'Найти контрольные точки':'Обновить список'}</button>
    {error&&<p role="alert">{error}</p>}
    {list&&list.length===0&&<p>Точки появятся после первого подтверждённого хода.</p>}
    {list&&list.length>0&&<ul>{list.map(s=><li key={s.version}><button className="secondary-button" disabled={pending} aria-pressed={selected===s.version} onClick={()=>setSelected(s.version)}>После хода {s.period ?? s.version}</button></li>)}</ul>}
    {selected!==null&&<p><button className="gold-button" disabled={pending} onClick={restore}>Создать ответвление</button> <button className="secondary-button" disabled={pending} onClick={()=>setSelected(null)}>Отмена</button></p>}
  </section>;
}
