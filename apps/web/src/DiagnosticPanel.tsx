import {useEffect,useState} from 'react';
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Option={id:string;label:string};
type Entry={id:string;title:string;prompt:string;answerType:string;options?:Option[];fields?:Option[];rows?:string[][];columns?:string[];unit?:string;total?:number;series?:{label:string;value:number}[]};
type Definition={track:string;title:string;tasks:Entry[];minAnswers:number};
type Result={track:string;answered:number;total:number;score:number;difficulty:{level:number;label:string};recommendations:{taskId:string;title:string;reasonLabel?:string}[];skills:{skillId:string;title:string;observed:boolean;score:number}[]};
type Answer=string|string[]|Record<string,string|number>;
const desc:Record<string,string>={marketing:'Маркетинг',python:'Python',javascript:'JavaScript',sql:'Аналитика SQL'};
const inputUsed=(x:Answer|undefined):x is Answer=>typeof x==='string'?!!x.trim():Array.isArray(x)?x.length>0:!!x&&Object.keys(x).length>0;
const msg=(error:unknown)=>error instanceof Error?error.message:'Диагностика недоступна.';
export default function DiagnosticPanel({api,signedIn,onPractice}:{api:Api;signedIn:boolean;onPractice:(id:string)=>void}){
  const [track,setTrack]=useState(''),[data,setData]=useState<Definition|null>(null),[result,setResult]=useState<Result|null>(null);
  const [answer,setAnswer]=useState<Record<string,Answer>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [saved,setSaved]=useState<Result[]>([]);
  useEffect(()=>{
    let live=true;
    if(signedIn)void api<Result[]>('/learning/diagnostics').then(rows=>{if(live)setSaved(rows)}).catch(()=>undefined);
    return()=>{live=false};
  },[api,signedIn]);
  useEffect(()=>{
    let live=true;
    if(track)void api<Definition>('/learning/diagnostic/'+track).then(d=>{if(live)setData(d)}).catch(e=>{if(live)setError(msg(e))});
    return()=>{live=false};
  },[track,api]);
  function select(t:string){setTrack(t);setData(null);setResult(null);setAnswer({});setError('')}
  function set(id:string,value:Answer){setAnswer(previous=>({...previous,[id]:value}))}
  const picked=data?.tasks.flatMap(t=>inputUsed(answer[t.id])?[{taskId:t.id,answer:answer[t.id]}]:[])??[];
  async function submit(){
    if(!data||picked.length<data.minAnswers||!signedIn||busy)return;
    setBusy(true);setError('');setResult(null);try{
      const updated=await api<Result>('/learning/diagnostic/'+data.track,'POST',{answers:picked});
      setResult(updated);setSaved(current=>[updated,...current.filter(r=>r.track!==updated.track)]);
    }catch(e){setError(msg(e))}finally{setBusy(false)}
  }
  return <section className="panel" aria-label="Диагностика навыков">
    <h2>С чего начать</h2><p>Добровольная диагностика помогает выбрать следующее упражнение. Она не добавляет ранг и не меняет игровой мир. Не знаешь ответ? Его можно пропустить.</p>
    {!signedIn&&<p>Проверь задания, а чтобы получить рекомендации, войди.</p>}
    <label className="form-field">Направление диагностики<select disabled={busy} value={track} onChange={e=>select(e.target.value)}><option value="">Не выбрано</option>{Object.entries(desc).map(([id,title])=><option key={id} value={id}>{title}</option>)}</select></label>
    {error&&<p role="alert">{error}</p>}
    {signedIn&&saved.length>0&&<details><summary>Предыдущие рекомендации</summary><div className="actions">{saved.map(r=><button type="button" className="secondary-button" key={r.track} disabled={busy} onClick={()=>setResult(r)}>{desc[r.track]??r.track} · {r.score}/100</button>)}</div></details>}
    {data&&<form onSubmit={e=>{e.preventDefault();void submit()}}><p>Ответь хотя бы на {data.minAnswers} задания. Отвечено: {picked.length}.</p>
      {data.tasks.map(t=>{
        const current=answer[t.id];
        const arr=Array.isArray(current)?current:[];
        const map=current&&typeof current==='object'&&!Array.isArray(current)?current:{};
        const toggle=(id:string)=>set(t.id,arr.includes(id)?arr.filter(x=>x!==id):[...arr,id]);
        return <fieldset key={t.id} disabled={busy} style={{minInlineSize:0}}>
          <legend>{t.title}</legend><p>{t.prompt}</p>
          {t.rows&&<div className="table-scroll"><table><caption>Исходные данные задания</caption>{t.columns&&<thead><tr>{t.columns.map((x,i)=><th key={i} scope="col">{x}</th>)}</tr></thead>}<tbody>{t.rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>}
          {t.series&&<ul>{t.series.map((p,i)=><li key={i}>{p.label}: {p.value}</li>)}</ul>}
          {t.answerType==='single'&&t.options?.map(o=><label key={o.id} style={{display:'block'}}><input type="radio" name={'diagnostic-'+t.id} checked={current===o.id} onChange={()=>set(t.id,o.id)}/> {o.label}</label>)}
          {t.answerType==='multiple'&&t.options?.map(o=><label key={o.id} style={{display:'block'}}><input type="checkbox" checked={arr.includes(o.id)} onChange={()=>toggle(o.id)}/> {o.label}</label>)}
          {t.answerType==='numeric'&&<label className="form-field">Число {t.unit&&'('+t.unit+')'}<input inputMode="decimal" value={typeof current==='string'?current:''} onChange={e=>set(t.id,e.target.value)}/></label>}
          {t.answerType==='order'&&<><div className="actions">{t.options?.map(o=><button type="button" className="secondary-button" key={o.id} aria-pressed={arr.includes(o.id)} onClick={()=>toggle(o.id)}>{o.label}</button>)}</div><ol>{arr.map(id=><li key={id}>{t.options?.find(o=>o.id===id)?.label??id}</li>)}</ol></>}
          {t.answerType==='mapping'&&t.fields?.map(f=><label className="form-field" key={f.id}>{f.label}<select value={String(map[f.id]??'')} onChange={e=>set(t.id,{...map,[f.id]:e.target.value})}><option value="">Выбери</option>{t.options?.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>)}
          {t.answerType==='allocation'&&t.fields?.map(f=><label className="form-field" key={f.id}>{f.label}<input type="number" min={0} step="any" value={map[f.id]??''} onChange={e=>set(t.id,{...map,[f.id]:e.target.value===''?'':Number(e.target.value)})}/></label>)}
          {inputUsed(current)&&<button type="button" className="secondary-button" onClick={()=>set(t.id,'')}>Пропустить задание</button>}
        </fieldset>;
      })}
      <button type="submit" className="gold-button" disabled={!signedIn||busy||picked.length<data.minAnswers}>Получить рекомендации</button>
    </form>}
    {result&&<div className="feedback" aria-live="polite">
      <h3>{result.difficulty.label}</h3><p>Ответов: {result.answered} из {result.total}. Результат по отвеченным заданиям: {result.score}/100.</p>
      {result.skills.length>0&&<ul>{result.skills.map(x=><li key={x.skillId}>{x.title}: {x.observed?x.score+'/100':'недостаточно данных'}</li>)}</ul>}
      <h4>Что потренировать</h4>
      <ul>{result.recommendations.map(x=><li key={x.taskId}><button className="secondary-button" type="button" onClick={()=>onPractice(x.taskId)}>{x.title}</button>{x.reasonLabel&&<p>{x.reasonLabel}</p>}</li>)}</ul>
    </div>}
  </section>;
}
