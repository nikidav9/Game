import {useEffect,useRef,useState} from 'react';
import ReviewLibrary from './ReviewLibrary';
import DiagnosticPanel from './DiagnosticPanel';
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Option={id:string;label:string};
type Task={id:string;kind:string;title:string;track:string;skillId:string;prompt:string;answerType:string;
  difficulty?:number;options?:Option[];fields?:Option[];columns?:string[];rows?:string[][];series?:{label:string;value:number}[];
  hintCount?:number;unit?:string;total?:number;lesson?:string;example?:string;worldNote?:string;};
type Skill={skillId:string;mastery:number;attempts:number;streak:number;nextReviewAt:string};
type Progress={skills:Skill[];ready:unknown[];suggested?:{taskId:string;reviewDue:boolean}[]};
type Result={grade:{passed:boolean;score:number;feedback:string;explanation?:string;hintsUsed?:number};progress:Skill};
const labels:Record<string,string>={marketing:'Маркетинг',python:'Python',javascript:'JavaScript',sql:'Аналитика SQL',general:'Общие навыки'};
const text=(e:unknown)=>e instanceof Error?e.message:'Действие не выполнено.';
const safeAnswer=(x:unknown)=>typeof x==='string'||typeof x==='number'||Array.isArray(x)||(x!==null&&typeof x==='object');
function newKey(){return globalThis.crypto?.randomUUID?.()??'attempt-'+Date.now()+'-'+Math.random().toString(36).slice(2)}
export default function PracticePanel({api,signedIn,requestedTaskId}:{api:Api;signedIn:boolean;requestedTaskId?:string}){
  const [tasks,setTasks]=useState<Task[]>([]),[progress,setProgress]=useState<Progress|null>(null);
  const [track,setTrack]=useState(''),[current,setCurrent]=useState<string|null>(null);
  const [answer,setAnswer]=useState<unknown>(''),[result,setResult]=useState<Result|null>(null),[error,setError]=useState(''),[pending,setPending]=useState(false);
  const [hints,setHints]=useState<string[]>([]),[hintPending,setHintPending]=useState(false);
  const section=useRef<HTMLElement>(null), currentTask=useRef(current), hintLock=useRef(false);
  currentTask.current=current;
  const task=tasks.find(t=>t.id===current);
  const listed=tasks.filter(t=>!track||track===t.track);
  const tracks=[...new Set(tasks.map(t=>t.track))];
  useEffect(()=>{
    let live=true;
    void api<Task[]>('/learning/tasks').then(list=>{if(live)setTasks(list)}).catch(e=>{if(live)setError(text(e))});
    if(signedIn)void api<Progress>('/learning/progress').then(p=>{if(live)setProgress(p)}).catch(e=>{if(live)setError(text(e))});
    return()=>{live=false};
  },[api,signedIn]);
  function select(t:Task){
    setCurrent(t.id);setResult(null);setHints([]);setError('');setAnswer(t.answerType==='order'?[]:t.answerType==='multiple'?[]:t.answerType==='mapping'||t.answerType==='allocation'?{}:'');
  }
  function fromReference(id:string){
    const t=tasks.find(x=>x.id===id);
    if(!t)return;
    setTrack(t.track);select(t);
    window.requestAnimationFrame(()=>section.current?.focus());
  }
  const consumed=useRef<string|null>(null);
  useEffect(()=>{
    if(!requestedTaskId||consumed.current===requestedTaskId)return;
    const task=tasks.find(t=>t.id===requestedTaskId);
    if(!task)return;
    consumed.current=requestedTaskId;setTrack(task.track);setCurrent(task.id);
    setResult(null);setHints([]);setError('');setAnswer(task.answerType==='order'||task.answerType==='multiple'?[]:task.answerType==='mapping'||task.answerType==='allocation'?{}:'');
    window.requestAnimationFrame(()=>section.current?.focus());
  },[requestedTaskId,tasks]);
  async function reveal(){
    if(!task||!signedIn||pending||hintLock.current||hints.length>=(task.hintCount??0))return;
    const target=task.id,index=hints.length;
    hintLock.current=true;setHintPending(true);setError('');
    try{
      const data=await api<{taskId:string;text:string}>('/learning/hints','POST',{taskId:target,index});
      if(currentTask.current===target)setHints(prev=>prev.length===index?[...prev,data.text]:prev);
    }catch(e){if(currentTask.current===target)setError(text(e))}
    finally{hintLock.current=false;setHintPending(false)}
  }
  async function submit(){
    if(!task||!signedIn||pending||hintPending||!safeAnswer(answer))return;
    setError('');setPending(true);setResult(null);
    try{
      const data=await api<Result>('/learning/attempts','POST',{taskId:task.id,answer,idempotencyKey:newKey()});
      setResult(data);
      setProgress(p=>({skills:[...(p?.skills??[]).filter(s=>s.skillId!==data.progress.skillId),data.progress],ready:p?.ready??[],suggested:p?.suggested}));
      void api<Progress>('/learning/progress').then(setProgress).catch(()=>undefined);
    }catch(e){setError(text(e))}
    finally{setPending(false)}
  }
  const arr=Array.isArray(answer)?answer as string[]:[];
  const values=answer!==null&&typeof answer==='object'&&!Array.isArray(answer)?answer as Record<string,string|number>:{};
  const due=progress?.skills.filter(s=>Date.parse(s.nextReviewAt)<=Date.now())??[];
  function step(id:string){if(task?.answerType==='order')setAnswer(arr.includes(id)?arr.filter(x=>x!==id):[...arr,id]);else setAnswer(arr.includes(id)?arr.filter(x=>x!==id):[...arr,id])}
  return <><section className="panel" tabIndex={-1} ref={section} aria-label="Практический тренажёр">
    <h2>Практический тренажёр</h2>
    <p>Самостоятельные задачи с разбором и рекомендациями для повторения. Практика не продвигает игровое время.</p>
    {!signedIn&&<p>Задачи можно изучать без аккаунта. Для проверки и сохранения войди.</p>}
    {due.length>0&&<p className="notice">К повторению готовы навыки: {due.map(s=>tasks.find(t=>t.skillId===s.skillId)?.title??s.skillId).join(', ')}.</p>}
    {!!progress?.suggested?.length&&<details><summary>Предложенные задания</summary><ul>{progress.suggested.slice(0,6).map(i=><li key={i.taskId}><button className="secondary-button" type="button" onClick={()=>fromReference(i.taskId)}>{tasks.find(t=>t.id===i.taskId)?.title??i.taskId}{i.reviewDue?' · пора повторить':''}</button></li>)}</ul></details>}
    <label className="form-field">Направление <select aria-label="Направление практики" value={track} onChange={e=>{setTrack(e.target.value);setCurrent(null);setResult(null);setHints([])}}><option value="">Все направления</option>{tracks.map(v=><option key={v} value={v}>{labels[v]??v}</option>)}</select></label>
    <label className="form-field">Задача <select aria-label="Задача практики" value={current??''} onChange={e=>{const t=tasks.find(x=>x.id===e.target.value);if(t)select(t);else setCurrent(null)}}><option value="">Выбери задачу</option>{listed.map(t=><option key={t.id} value={t.id}>{t.title}{t.difficulty?(' · '+t.difficulty+'/6'):''}</option>)}</select></label>
    {error&&<p role="alert">{error}</p>}
    {task&&<section aria-label={task.title}>
      <h3>{task.title}</h3>
      {task.lesson&&<p>{task.lesson}</p>}{task.example&&<p><strong>Пример:</strong> {task.example}</p>}
      <p>{task.prompt}</p>
      {task.rows&&<div className="table-scroll"><table><caption>Исходные данные</caption>{task.columns&&<thead><tr>{task.columns.map((x,i)=><th key={i} scope="col">{x}</th>)}</tr></thead>}<tbody>{task.rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>}
      {task.series&&<div className="table-scroll"><table><caption>Точки учебного графика</caption><tbody>{task.series.map((p,i)=><tr key={i}><th scope="row">{p.label}</th><td><meter max={Math.max(1,...task.series!.map(x=>x.value))} value={Math.max(0,p.value)} aria-label={p.label}/> {p.value}</td></tr>)}</tbody></table></div>}
      {task.answerType==='none'?<p>Практика с кодом или запросом проверяется в соответствующей игровой кампании.</p>:
      <form onSubmit={e=>{e.preventDefault();void submit()}}><fieldset disabled={pending||hintPending||!signedIn} style={{minInlineSize:0}}>
        <legend>Ответ</legend>
        {task.answerType==='single'&&task.options?.map(o=><label key={o.id} style={{display:'block'}}><input type="radio" name={'practice-'+task.id} value={o.id} checked={answer===o.id} onChange={()=>setAnswer(o.id)}/> {o.label}</label>)}
        {task.answerType==='multiple'&&task.options?.map(o=><label key={o.id} style={{display:'block'}}><input type="checkbox" checked={arr.includes(o.id)} onChange={()=>step(o.id)}/> {o.label}</label>)}
        {task.answerType==='order'&&<><p>Нажимай пункты в нужном порядке. Повторное нажатие убирает пункт.</p><div className="actions">{task.options?.map(o=><button type="button" className="secondary-button" key={o.id} onClick={()=>step(o.id)} aria-pressed={arr.includes(o.id)}>{o.label}</button>)}</div><ol>{arr.map(id=><li key={id}>{task.options?.find(o=>o.id===id)?.label??id}</li>)}</ol></>}
        {task.answerType==='numeric'&&<label className="form-field">Число {task.unit&&'('+task.unit+')'}<input inputMode="decimal" required value={String(answer)} onChange={e=>setAnswer(e.target.value)}/></label>}
        {task.answerType==='mapping'&&task.fields?.map(f=><label className="form-field" key={f.id}>{f.label}<select required value={String(values[f.id]??'')} onChange={e=>setAnswer({...values,[f.id]:e.target.value})}><option value="">Выбери соответствие</option>{task.options?.map(o=><option value={o.id} key={o.id}>{o.label}</option>)}</select></label>)}
        {task.answerType==='allocation'&&<>{task.total!==undefined&&<p>Распредели всего {task.total}.</p>}{task.fields?.map(f=><label className="form-field" key={f.id}>{f.label}<input type="number" min={0} step="any" required value={values[f.id]??''} onChange={e=>setAnswer({...values,[f.id]:e.target.value===''?'':Number(e.target.value)})}/></label>)}</>}
        <button type="submit" className="gold-button">Проверить ответ</button>
      </fieldset></form>}
      {!!hints.length&&<ul aria-label="Открытые подсказки">{hints.map((s,i)=><li key={i}>{s}</li>)}</ul>}
      {signedIn&&hints.length<(task.hintCount??0)&&<p><button className="secondary-button" type="button" disabled={pending||hintPending} onClick={()=>void reveal()}>Открыть подсказку</button></p>}
      {result&&<div className="feedback" aria-live="polite"><p>{result.grade.passed?'Задача зачтена':'Нужно ещё поработать'} · {result.grade.score}/100{result.grade.hintsUsed?' · с подсказкой':''}</p><p>{result.grade.feedback}</p>{result.grade.explanation&&<p>{result.grade.explanation}</p>}<p>Освоение навыка: {result.progress.mastery}/100. Следующее повторение: {new Date(result.progress.nextReviewAt).toLocaleDateString('ru-RU')}.</p></div>}
      {task.worldNote&&<p>{task.worldNote}</p>}
    </section>}
  </section><DiagnosticPanel api={api} signedIn={signedIn} onPractice={fromReference}/><ReviewLibrary api={api} onPractice={fromReference}/></>;
}
