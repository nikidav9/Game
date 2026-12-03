import {useEffect,useRef,useState,type FormEvent} from 'react';
import {DEFAULT_MARKETING_CONFIG} from '../../../packages/world-engine/marketing.mjs';

type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Config=Record<keyof typeof DEFAULT_MARKETING_CONFIG,number>;
type Revision={version:number;config:Config};
type Draft=Record<keyof Config,string>;
const path='/admin/marketing-config';
const fields=[
  ['initialBudget','Стартовый рекламный бюджет, ₽',0,100000,1],
  ['dailyBaseVisitors','Обычные посетители за день',0,500,1],
  ['initialTrust','Стартовое доверие',0,100,1],
  ['averageCheck','Средний чек, ₽',1,10000,1],
  ['grossMargin','Валовая маржа, %',0.01,100,0.01],
  ['weeklyOperatingCosts','Операционные расходы за неделю, ₽',0,500000,1],
  ['dailyCapacity','Вместимость за день',1,500,1],
  ['maximumWeeklyAdBudget','Лимит рекламы за неделю, ₽',0,50000,1],
  ['crisisAdBudget','Лимит рекламы в кризисе, ₽',0,50000,1],
  ['seoDelay','Задержка отдачи SEO, недель',1,48,1],
] as const;
function asDraft(config:Config):Draft{
  return Object.fromEntries(fields.map(([key])=>[key,String(key==='grossMargin'?Number((config[key]*100).toPrecision(12)):config[key])])) as Draft;
}
function asConfig(draft:Draft):Config{
  return Object.fromEntries(fields.map(([key])=>[
    key,key==='grossMargin'?Number(draft[key])/100:Number(draft[key]),
  ])) as Config;
}
function errorText(error:unknown){
  return error instanceof Error?error.message:'Не удалось получить настройки.';
}
export default function MarketingConfigPanel({api}:{api:Api}){
  const [revision,setRevision]=useState<Revision>();
  const [draft,setDraft]=useState<Draft>(()=>asDraft(DEFAULT_MARKETING_CONFIG));
  const [pending,setPending]=useState(true),[conflict,setConflict]=useState(false);
  const [failure,setFailure]=useState(''),[notice,setNotice]=useState('');
  const [requestNumber,setRequestNumber]=useState(0);
  const mounted=useRef(false),busy=useRef(false);
  useEffect(()=>{
    mounted.current=true;
    return()=>{mounted.current=false;};
  },[]);
  useEffect(()=>{
    let live=true;
    setPending(true);
    void api<Revision>(path).then(value=>{
      if(!live)return;
      setRevision(value);setDraft(asDraft(value.config));setConflict(false);setFailure('');
    }).catch(error=>{if(live)setFailure(errorText(error));}).finally(()=>{if(live)setPending(false);});
    return()=>{live=false;};
  },[api,requestNumber]);
  const savedDraft=revision?asDraft(revision.config):null;
  const dirty=!!savedDraft&&fields.some(([key])=>draft[key]!==savedDraft[key]);
  function reload(){
    setFailure('');setNotice('');setRequestNumber(value=>value+1);
  }
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!revision||!dirty||conflict||pending||busy.current||!event.currentTarget.checkValidity())return;
    const config=asConfig(draft);
    if(config.dailyBaseVisitors>config.dailyCapacity){setFailure('Обычных посетителей не может быть больше дневной вместимости.');return;}
    if(config.crisisAdBudget>config.maximumWeeklyAdBudget){setFailure('Лимит в кризисе не может превышать недельный лимит.');return;}
    busy.current=true;setPending(true);setFailure('');setNotice('');
    try{
      const changed=await api<Revision>(path,'PATCH',{expectedVersion:revision.version,config});
      if(!mounted.current)return;
      setRevision(changed);setDraft(asDraft(changed.config));
      setNotice('Настройки сохранены. Уже созданные миры не изменились.');
    }catch(error){
      if(!mounted.current)return;
      if((error as {status?:number})?.status===409){
        setConflict(true);setFailure('Другой сеанс уже изменил настройки. Черновик остался на экране. Загрузить действующую редакцию можно кнопкой ниже.');
      }else setFailure(errorText(error));
    }finally{
      busy.current=false;
      if(mounted.current)setPending(false);
    }
  }
  return <section className="panel" aria-labelledby="cafe-config-title">
    <h2 id="cafe-config-title">Экономика кофейни «Зерно»</h2>
    <p>Изменения применяются только к новым онлайн-мирам. Они не затрагивают существующие кофейни, гостевую кампанию и перенос пробной недели.</p>
    {revision&&<p>Действующая редакция: {revision.version===0?'стандартная':revision.version}.</p>}
    {pending&&<p role="status">Обновляем параметры…</p>}
    {failure&&<p className="notice" role="alert">{failure}</p>}
    {notice&&<p role="status">{notice}</p>}
    {revision&&<form onSubmit={save}>
      <fieldset disabled={pending||conflict} style={{minInlineSize:0}}>
        <legend>Параметры для новых миров</legend>
        <div className="form-grid">{fields.map(([key,label,min,max,step])=><label key={key} className="form-field">{label}
          <input type="number" required min={min} max={max} step={step} value={draft[key]}
            onChange={event=>setDraft(old=>({...old,[key]:event.target.value}))}/>
        </label>)}</div>
        <button type="submit" className="gold-button" disabled={!dirty}>Сохранить новую редакцию</button>{' '}
        <button type="button" className="secondary-button" onClick={()=>{setDraft(asDraft(DEFAULT_MARKETING_CONFIG));setFailure('');setNotice('Стандартные значения подставлены в черновик.');}}>Подставить стандартные значения</button>
      </fieldset>
    </form>}
    {(!revision||conflict)&&!pending&&<button type="button" className="secondary-button" onClick={reload}>Загрузить действующую редакцию</button>}
  </section>;
}
