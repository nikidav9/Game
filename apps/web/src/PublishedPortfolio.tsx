import {useEffect,useState} from 'react';
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Record={id:string;slug:string;createdAt:string};
type Project={campaign:string;confirmedTurns:number;checkedLabs:number;completed:boolean};
type Public={label:string;projects:Project[]};
type WorldInput={id:string;state:{trackId?:string;period?:number;week?:number;title?:string};profile?:{name?:string}};
const title=(state:WorldInput['state'])=>state.title??(state.trackId??'Кофейня «Зерно»');
const errorText=(e:unknown)=>e instanceof Error?e.message:'Действие не выполнено.';
const link=(slug:string)=>window.location.origin+'/#portfolio='+encodeURIComponent(slug);
export default function PublishedPortfolio({api,worlds}:{api:Api;worlds:WorldInput[]}){
  const [selected,setSelected]=useState<string[]>([]),[ack,setAck]=useState(false),[items,setItems]=useState<Record[]>([]);
  const [error,setError]=useState(''),[pending,setPending]=useState(false),[removeId,setRemove]=useState<string|null>(null);
  const eligible=worlds.filter(w=>Number(w.state.period??w.state.week)>0).slice(0,20);
  useEffect(()=>{let mounted=true;void api<Record[]>('/portfolio').then(a=>{if(mounted)setItems(a)}).catch(e=>{if(mounted)setError(errorText(e))});return()=>{mounted=false}},[api]);
  async function publish(){
    if(!ack||!selected.length||pending)return;
    setError('');setPending(true);
    try{
      const newLink=await api<Record>('/portfolio','POST',{worldIds:selected,acknowledgePublic:true});
      setItems(p=>[newLink,...p]);setAck(false);setSelected([]);
    }catch(e){setError(errorText(e))}finally{setPending(false)}
  }
  async function revoke(id:string){
    if(pending||removeId!==id)return;
    setError('');setPending(true);
    try{await api('/portfolio/'+encodeURIComponent(id),'DELETE');setItems(p=>p.filter(x=>x.id!==id));setRemove(null)}
    catch(e){setError(errorText(e))} finally{setPending(false)}
  }
  return <section className="panel">
    <h2>Ссылка на учебное портфолио</h2>
    <p>Опубликоваться можно только по твоему действию. Ссылка показывает выбранные кампании и общие итоги, но не имя, почту, тексты решений или код.</p>
    {error&&<p role="alert">{error}</p>}
    {!eligible.length?<p>После первого подтверждённого хода можно включить мир в ссылку.</p>:<form onSubmit={e=>{e.preventDefault();void publish()}}>
      <fieldset disabled={pending} style={{minInlineSize:0}}><legend>Выбери миры</legend>
        {eligible.map(w=><label key={w.id} style={{display:'block'}}><input type="checkbox" checked={selected.includes(w.id)} onChange={()=>setSelected(xs=>xs.includes(w.id)?xs.filter(x=>x!==w.id):[...xs,w.id])}/> {title(w.state)} · {w.state.period??w.state.week} ходов</label>)}
        <p><label><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/> Ссылка доступна всем, у кого она есть.</label></p>
        <button type="submit" className="gold-button" disabled={!ack||!selected.length||pending}>Создать ссылку</button>
      </fieldset>
    </form>}
    {items.map(item=><div key={item.id} className="feedback">
      <label className="form-field">Публичная ссылка от {new Date(item.createdAt).toLocaleDateString('ru-RU')}<input readOnly value={link(item.slug)} onFocus={e=>e.currentTarget.select()}/></label>
      <a href={link(item.slug)} target="_blank" rel="noopener noreferrer">Открыть портфолио</a>
      {removeId===item.id?<p><button className="secondary-button" disabled={pending} type="button" onClick={()=>void revoke(item.id)}>Подтвердить отзыв ссылки</button> <button type="button" className="secondary-button" onClick={()=>setRemove(null)}>Отмена</button></p>:<p><button type="button" className="secondary-button" disabled={pending} onClick={()=>setRemove(item.id)}>Отозвать ссылку</button></p>}
    </div>)}
  </section>;
}
export function PublicPortfolio({api,slug,onClose}:{api:Api;slug:string;onClose:()=>void}){
  const [data,setData]=useState<Public|null>(null),[error,setError]=useState('');
  useEffect(()=>{let live=true;void api<Public>('/portfolio/public/'+encodeURIComponent(slug)).then(x=>{if(live)setData(x)}).catch(()=>{if(live)setError('Ссылка не найдена или была отозвана.')});return()=>{live=false}},[api,slug]);
  useEffect(()=>{
    const tag=document.createElement('meta');tag.name='robots';tag.content='noindex,nofollow';document.head.append(tag);
    return()=>tag.remove();
  },[]);
  return <main className="panel"><h1>Учебное портфолио SkillTools</h1>{error?<p role="alert">{error}</p>:data?<><p>{data.label}</p><ul>{data.projects.map((p,i)=><li key={i}><strong>{p.campaign}</strong>: {p.confirmedTurns} ходов, {p.checkedLabs} проверенных работ. {p.completed?'Кампания завершена.':'Кампания в процессе.'}</li>)}</ul></>:<p aria-busy="true">Загрузка…</p>}<button type="button" className="secondary-button" onClick={onClose}>Перейти в SkillTools</button></main>;
}
