import {useEffect,useMemo,useState} from 'react';
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Lesson={id:string;tracks:string[];term:string;definition:string;example:string;mistake:string;practiceIds:string[]};
const names:Record<string,string>={marketing:'Маркетинг',python:'Python',javascript:'JavaScript',sql:'Аналитика SQL',uxui:'UX/UI',devops:'DevOps','product-manager':'Продукт',founder:'Бизнес',security:'Защита систем'};
export default function ReviewLibrary({api,onPractice}:{api:Api;onPractice?:(id:string)=>void}){
  const [lessons,setLessons]=useState<Lesson[]|null>(null),[text,setText]=useState(''),[track,setTrack]=useState(''),[error,setError]=useState(false);
  useEffect(()=>{
    let live=true;
    void api<Lesson[]>('/learning/review-lessons').then(v=>{if(live)setLessons(v)}).catch(()=>{if(live)setError(true)});
    return()=>{live=false};
  },[api]);
  const tracks=useMemo(()=>[...new Set((lessons??[]).flatMap(x=>x.tracks))],[lessons]);
  const query=text.trim().toLocaleLowerCase('ru-RU');
  const results=useMemo(()=>(lessons??[]).filter(l=>(!track||l.tracks.includes(track))&&(!query||[l.term,l.definition,l.example,l.mistake].some(x=>x.toLocaleLowerCase('ru-RU').includes(query)))),[lessons,track,query]);
  return <section className="panel" aria-label="Справочник приёмов">
    <h2>Справочник приёмов</h2><p>Определения, короткие примеры и типичные ошибки.</p>
    {error?<p role="alert">Справочник временно недоступен.</p>:!lessons?<p aria-busy="true">Загрузка…</p>:<>
      <div className="form-grid"><label className="form-field">Поиск по справочнику<input type="search" value={text} onChange={e=>setText(e.target.value)}/></label><label className="form-field">Направление<select value={track} onChange={e=>setTrack(e.target.value)}><option value="">Все направления</option>{tracks.map(v=><option key={v} value={v}>{names[v]??v}</option>)}</select></label></div>
      <p role="status">Найдено: {results.length}.</p>
      {results.map(l=><details key={l.id}><summary>{l.term}</summary><p>{l.definition}</p><p><strong>Пример:</strong> {l.example}</p><p><strong>Частая ошибка:</strong> {l.mistake}</p>
        {!!onPractice&&l.practiceIds.map((id,i)=><button type="button" className="secondary-button" key={id} onClick={()=>onPractice(id)}>Упражнение {i+1}</button>)}</details>)}
    </>}
  </section>;
}
