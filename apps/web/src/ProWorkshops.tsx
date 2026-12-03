import {useEffect,useRef,useState} from 'react';
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Option={id:string;label:string};
type Task={id:string;workshopId:string;stage:number;title:string;lesson?:string;prompt:string;answerType:string;
  options?:Option[];fields?:Option[];unit?:string;total?:number;example?:string;hints?:string[];columns?:string[];rows?:string[][]};
type Workshop={id:string;title:string;track:string;brief:string;tools:string[];steps:number};
type WorkshopData={workshops:Workshop[];tasks:Task[];completed:string[]};
type Result={grade:{passed:boolean;score:number;feedback:string;explanation?:string};completed:boolean;workshopCompleted:boolean};
type Answer=string|string[]|Record<string,string|number>;
const zero=(task:Task):Answer=>task.answerType==='multiple'||task.answerType==='order'?[]:task.answerType==='allocation'||task.answerType==='mapping'?{}:'';
const issue=(x:unknown)=>x instanceof Error?x.message:'Запрос не выполнен.';
const key=()=>globalThis.crypto?.randomUUID?.()??'attempt-'+Date.now()+'-'+Math.random().toString(36).slice(2);
export default function ProWorkshops({api,signedIn,onPlans}:{api:Api;signedIn:boolean;onPlans:()=>void}){
  const [data,setData]=useState<WorkshopData|null>(null),[checking,setChecking]=useState(false),[blocked,setBlocked]=useState(false);
  const [workshopId,setWorkshop]=useState<string|null>(null),[taskId,setTask]=useState<string|null>(null);
  const [answer,setAnswer]=useState<Answer>(''),[grade,setGrade]=useState<Result|null>(null),[error,setError]=useState('');
  const pendingAttempt=useRef<{fingerprint:string,id:string}|null>(null);
  const pending=useRef(false);
  const workshop=data?.workshops.find(w=>w.id===workshopId);
  const task=data?.tasks.find(t=>t.id===taskId);
  function open(t:Task){setTask(t.id);setAnswer(zero(t));setGrade(null);setError('');pendingAttempt.current=null}
  async function refresh(){
    if(!signedIn)return;
    try{setData(await api<WorkshopData>('/learning/pro/tasks'));setBlocked(false)}
    catch(e){if((e as {status?:number})?.status===403){setBlocked(true);setData(null)}else setError(issue(e))}
  }
  useEffect(()=>{
    let live=true;
    if(signedIn)void api<WorkshopData>('/learning/pro/tasks').then(v=>{if(live)setData(v)}).catch(e=>{
      if(!live)return;
      if((e as {status?:number})?.status===403){setBlocked(true);setData(null)}else setError(issue(e))
    });
    return()=>{live=false};
  },[api,signedIn]);
  async function gradeTask(){
    if(!task||pending.current)return;
    pending.current=true;setChecking(true);setError('');setGrade(null);
    const fingerprint=JSON.stringify([task.id,answer]);
    const id=pendingAttempt.current?.fingerprint===fingerprint?pendingAttempt.current.id:key();
    pendingAttempt.current={fingerprint,id};
    try{
      const response=await api<Result>('/learning/pro/attempts','POST',{taskId:task.id,answer,idempotencyKey:id});
      setGrade(response);pendingAttempt.current=null;
      if(response.completed)await refresh();
    }catch(e){if((e as {status?:number})?.status===403){setBlocked(true);setData(null)}else setError(issue(e))}
    finally{pending.current=false;setChecking(false)}
  }
  const arr=Array.isArray(answer)?answer:[];
  const map=answer&&typeof answer==='object'&&!Array.isArray(answer)?answer:{};
  const add=(id:string)=>setAnswer(arr.includes(id)?arr.filter(x=>x!==id):[...arr,id]);
  return <section className="panel" id="pro-workshops">
    <h2>Профессиональные мастерские Pro</h2>
    <p>Бесплатный доступ Pro открывает дополнительные кейсы. Каждый этап проверяется по твоему решению; базовые кампании доступны и без активации.</p>
    {error&&<p role="alert">{error}</p>}
    {(!signedIn||blocked)&&<><p>{signedIn?'Активируй бесплатный доступ в разделе Pro.':'Войди, чтобы проверить доступ.'}</p><button className="secondary-button" type="button" onClick={onPlans}>Бесплатный доступ Pro</button></>}
    {signedIn&&!blocked&&!data&&!error&&<p aria-busy="true">Проверяю доступ…</p>}
    {data&&<div className="catalog-grid">{data.workshops.map(w=>{
      const list=data.tasks.filter(t=>t.workshopId===w.id);
      return <button className="secondary-button" type="button" key={w.id} disabled={checking} aria-pressed={workshopId===w.id} onClick={()=>{
        setWorkshop(w.id);const active=list.find(t=>!data.completed.includes(t.id))??list[0];if(active)open(active)
      }}>{w.title} · {list.filter(t=>data.completed.includes(t.id)).length}/{w.steps}</button>
    })}</div>}
    {workshop&&<><h3>{workshop.title}</h3><p>{workshop.brief}</p>{workshop.tools?.length>0&&<p>Инструменты: {workshop.tools.join(', ')}.</p>}
      <div className="actions">{data?.tasks.filter(t=>t.workshopId===workshop.id).map(t=><button type="button" className="secondary-button" key={t.id} disabled={checking} aria-pressed={task?.id===t.id} onClick={()=>open(t)}>{t.stage}. {t.title}{data.completed.includes(t.id)?' ✓':''}</button>)}</div>
    </>}
    {task&&<div><h3>{task.title}</h3>{task.lesson&&<p>{task.lesson}</p>}<p>{task.prompt}</p>
      {task.example&&<p>Пример: {task.example}</p>}
      {task.rows&&<div className="table-scroll"><table><caption>Данные кейса</caption>{task.columns&&<thead><tr>{task.columns.map((x,i)=><th key={i} scope="col">{x}</th>)}</tr></thead>}<tbody>{task.rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>}
      <form onSubmit={e=>{e.preventDefault();void gradeTask()}}><fieldset disabled={checking} style={{minInlineSize:0}}><legend>Решение</legend>
        {task.answerType==='single'&&task.options?.map(o=><label key={o.id} style={{display:'block'}}><input type="radio" name={'pro-'+task.id} required checked={answer===o.id} onChange={()=>setAnswer(o.id)}/> {o.label}</label>)}
        {task.answerType==='multiple'&&task.options?.map(o=><label key={o.id} style={{display:'block'}}><input type="checkbox" checked={arr.includes(o.id)} onChange={()=>add(o.id)}/> {o.label}</label>)}
        {task.answerType==='order'&&<><p>Выбери пункты в нужном порядке.</p><div className="actions">{task.options?.map(o=><button className="secondary-button" type="button" key={o.id} aria-pressed={arr.includes(o.id)} onClick={()=>add(o.id)}>{o.label}</button>)}</div><ol>{arr.map(id=><li key={id}>{task.options?.find(o=>o.id===id)?.label??id}</li>)}</ol></>}
        {task.answerType==='numeric'&&<label className="form-field">Число {task.unit&&'('+task.unit+')'}<input inputMode="decimal" required value={String(answer)} onChange={e=>setAnswer(e.target.value)}/></label>}
        {task.answerType==='mapping'&&task.fields?.map(f=><label className="form-field" key={f.id}>{f.label}<select required value={String(map[f.id]??'')} onChange={e=>setAnswer({...map,[f.id]:e.target.value})}><option value="">Выбери</option>{task.options?.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>)}
        {task.answerType==='allocation'&&<>{task.total!==undefined&&<p>Всего: {task.total}.</p>}{task.fields?.map(f=><label className="form-field" key={f.id}>{f.label}<input type="number" step="any" min={0} required value={map[f.id]??''} onChange={e=>setAnswer({...map,[f.id]:e.target.value===''?'':Number(e.target.value)})}/></label>)}</>}
        <button type="submit" className="gold-button">Проверить этап</button>
      </fieldset></form>
      {!!task.hints?.length&&<details><summary>Подсказки</summary><ul>{task.hints.map(s=><li key={s}>{s}</li>)}</ul></details>}
      {grade&&<div className="feedback" aria-live="polite"><p>{grade.grade.passed?'Работа принята':'Нужно уточнить решение'} · {grade.grade.score}/100</p><p>{grade.grade.feedback}</p>{grade.workshopCompleted&&<p>Мастерская завершена.</p>}</div>}
    </div>}
  </section>;
}
