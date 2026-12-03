import {lazy,Suspense,useRef,useState,type FormEvent,type ReactNode,type Ref} from 'react';
import {techTracks,techDatasets} from '../../../content/tech-tracks.mjs';
import {marketingWorlds} from '../../../content/marketing-worlds.mjs';
import {specialtyWorlds} from '../../../content/specialty-worlds.mjs';
import TechScene,{type TechSceneTarget} from './TechScene';
import MarketingScene from './MarketingScene';
import SpecialtyScene from './SpecialtyScene';
import {useCampaignDraft} from './campaign-drafts';

const Editor=lazy(()=>import('./TechEditor'));
type OriginalTrackId=keyof typeof techTracks;
type MarketingTrackId=keyof typeof marketingWorlds;
type SpecialtyTrackId=keyof typeof specialtyWorlds;
export type TrackId=OriginalTrackId|MarketingTrackId|SpecialtyTrackId;
type TrackChoice={id:string;label:string;explanation:string};
type TrackLab={kind:string;language?:string;starter?:string;prompt?:string;examples?:{input?:unknown;expected:unknown}[];table?:{columns:string[];rows:string[][]}};
type TrackChapter={id:string;title:string;npc:string;brief:string;skills:string[];lesson:string;lab:TrackLab;choices:TrackChoice[]};
export type TrackDefinition={title:string;job:string;company:string;period:string;target:string;metricLabels?:Record<string,string>;chapters:TrackChapter[]};
const tracks:Record<TrackId,TrackDefinition>={...techTracks,...marketingWorlds,...specialtyWorlds};
const isMarketing=(id:TrackId):id is MarketingTrackId=>Object.hasOwn(marketingWorlds,id);
const isSpecialty=(id:TrackId):id is SpecialtyTrackId=>Object.hasOwn(specialtyWorlds,id);
export type TechDecision={optionId:string;source?:string};
export type Grade={passed:boolean;message:string;preview?:unknown};
export type TechReport={period:number;chapter:number|string;choice:string;feedback:string;outcome:string;metrics:Record<string,unknown>;grade?:Grade; ending?:string|null};
export type TechState={trackId:TrackId;period:number;chapter:number;status:string;metrics:Record<string,unknown>;history:TechReport[];ending?:string|null;crisis?:boolean};
export type TechWorldRecord={id:string;version:number;state:TechState;profile?:{name:string}};
type TechPage='world'|'tasks'|'projects'|'skills'|'achievements';
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const trackLabels:Record<OriginalTrackId,{icon:string;area:string;subtitle:string;theme:string}> = {
  python:{icon:'Py',area:'РАЗРАБОТКА',subtitle:'Команда заказов · стартап «Импульс»',theme:'python'},
  javascript:{icon:'JS',area:'ВЕБ-РАЗРАБОТКА',subtitle:'Клиентские проекты · веб-студия',theme:'javascript'},
  sql:{icon:'SQL',area:'АНАЛИТИКА',subtitle:'Финансы и продукт · торговая компания',theme:'sql'},
};
const labels:Record<string,string> = {
  users:'Пользователи', defects:'Дефекты', queue:'Заказы в очереди', latencyMs:'Время обработки', trust:'Доверие тимлида',
  hours:'Часы работы', rolledBack:'Откат релиза', mobileCheckout:'Заказы с телефона', desktopCheckout:'Заказы с компьютера',
  mobileConversion:'Конверсия с телефона', desktopConversion:'Конверсия с компьютера', timeMs:'Время загрузки',
  manualTickets:'Ручные обращения', satisfaction:'Довольство клиента', confidence:'Доверие к отчёту',
  revenue:'Выручка', contribution:'Вклад в прибыль', returnedUnits:'Возвращённые единицы', assortment:'Ассортимент',
};
const sqlCriteria:Record<string,string>={filter:'Верни id, product_id и quantity только для оплаченных заказов; отсортируй по id.',category:'Верни product_id, units (сумма количеств) и revenue (цена × количество). Сгруппируй оплаченные заказы по товару.',margins:'Верни product_id, revenue, refunds, cost, ad_spend, contribution. Возврат вычитается по цене за единицу, себестоимость считается для оставшегося количества, расход на рекламу вычитается из вклада.'};
const decisions:Record<string,string> = {
  rollback:'Релиз отозван', staged:'Поэтапный релиз', released:'Версия выпущена', accepted:'Магазин принят',
  revision:'Магазин на доработке', improved:'Вклад улучшен', review:'Нужен повторный анализ', developing:'Работа продолжается', crisis:'Нужен антикризисный ход', recovery:'Показатели восстанавливаются', success:'Цель достигнута', struggling:'Цель пока не достигнута'
};
const isTable=(v:unknown):v is Record<string,unknown>[]=>Array.isArray(v)&&v.every(r=>r!==null&&typeof r==='object'&&!Array.isArray(r));
function textValue(v:unknown): string {
  if(v==null)return '—';
  if(typeof v==='number')return Number.isFinite(v)?number.format(v):'—';
  if(typeof v==='string')return v.slice(0,320);
  if(typeof v==='boolean')return v?'Да':'Нет';
  return '—';
}
function metricValue(key:string,v:unknown,label=''){
  if(typeof v==='number'){
    if(label.endsWith(', %'))return number.format(v)+'%';
    if(label.includes('₽')||['revenue','contribution'].includes(key))return money.format(v);
    if(key.includes('Conversion')||['coverage','leadToPayment','checkoutRate','activationRate','d1','d7','d30','churn','winRate','availability','errorRate','changeFailureRate','managedCoverage','strongAuthCoverage'].includes(key))return number.format(v*100)+'%';
    if(['roas','categoryRoas'].includes(key))return number.format(v)+'×';
    if(key.endsWith('Ms'))return number.format(v)+' мс';
    if(['trust','satisfaction','confidence'].includes(key))return number.format(v)+'/100';
  }
  if(key==='assortment'&&typeof v==='string'){
    if(v==='unchanged')return 'Без изменений';
    return 'Продвижение сокращено: '+(techDatasets.sql.products.find(p=>'limited:'+p.id===v)?.name??'товар');
  }
  return textValue(v);
}
export function TechMetrics({metrics,trackId}:{metrics:Record<string,unknown>;trackId?:TrackId}){
  const mapping=(trackId&&tracks[trackId].metricLabels)||labels;
  return <dl className="metric-grid">{Object.entries(metrics).filter(([k])=>Object.hasOwn(mapping,k)).map(([k,v])=><div key={k}><dt>{mapping[k].replace(/, (?:₽|%|мс)$/,'')}</dt><dd>{metricValue(k,v,mapping[k])}</dd></div>)}</dl>;
}
function DataTable({rows,caption}:{rows:Record<string,unknown>[];caption?:string}){
  if(!rows.length)return <p>Нет строк.</p>;
  const keys=Object.keys(rows[0]).slice(0,16);
  return <div className="table-scroll"><table>{caption&&<caption>{caption}</caption>}<thead><tr>{keys.map(k=><th key={k} scope="col">{k}</th>)}</tr></thead><tbody>{rows.slice(0,50).map((r,i)=><tr key={i}>{keys.map(k=><td key={k}>{textValue(r[k])}</td>)}</tr>)}</tbody></table></div>;
}
function record(v:unknown):Record<string,unknown>|null {
  return v!=null && typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
}
function Preview({data}:{data:unknown}){
  if(data==null)return null;
  if(isTable(data))return <DataTable rows={data} caption="Результат проверки"/>;
  const preview=record(data);
  if(!preview)return <p>{textValue(data)}</p>;
  switch(preview.kind){
    case 'landing':return <article className="job-card" aria-label="Учебный макет карточки товара"><p className="eyebrow">ПРЕВЬЮ ПРОВЕРЕННОЙ РАЗМЕТКИ</p><h4>{textValue(preview.title)}</h4><p>{textValue(preview.price)}</p><span className="week-badge">{textValue(preview.button)}</span></article>;
    case 'checkout':return <article className="job-card" aria-label="Учебный макет формы заказа"><p className="eyebrow">ПРЕВЬЮ ПРОВЕРЕННОЙ ФОРМЫ</p><strong>{textValue(preview.label)}</strong><p>{textValue(preview.help)}</p><span className="week-badge">{textValue(preview.button)}</span></article>;
    case 'cart':return <article className="job-card"><p className="eyebrow">ПРОВЕРКА СОБЫТИЯ</p><p>Нажатий: {textValue(preview.clicks)}. Товаров в корзине: <strong>{textValue(preview.count)}</strong>.</p></article>;
    case 'inventory':return <article className="job-card"><p className="eyebrow">ПРОВЕРКА УЧЕБНОГО API</p><p>В наличии: {textValue(preview.count)}. Ответ при ошибке: {textValue(preview.error)}.</p></article>;
  }
  if(isTable(preview.rows))return <DataTable rows={preview.rows} caption="Результат SQL-запроса"/>;
  if(Array.isArray(preview.rows)&&preview.rows.every(Array.isArray) && Array.isArray(preview.columns) && preview.columns.every(c=>typeof c==='string')){
    const cols=preview.columns as string[];
    return <DataTable rows={(preview.rows as unknown[][]).map(row=>Object.fromEntries(cols.map((c,i)=>[c,row[i]])))} caption="Результат SQL-запроса"/>;
  }
  const output=Object.entries(preview).filter(([,v])=>v==null||['number','string','boolean'].includes(typeof v)).slice(0,12);
  return output.length?<dl className="metric-grid">{output.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{textValue(v)}</dd></div>)}</dl>:null;
}
function Dataset({trackId,metrics,table}:{trackId:TrackId;metrics:Record<string,unknown>;table?:TrackLab['table']}){
  if(isMarketing(trackId)||isSpecialty(trackId))return <><p>Учебные данные сценария. Показатели пересчитываются только после принятого решения.</p>
    {table&&<div className="table-scroll"><table><caption>Исходные данные эпизода</caption><thead><tr>{table.columns.map((column,i)=><th key={i} scope="col">{column}</th>)}</tr></thead><tbody>{table.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{textValue(cell)}</td>)}</tr>)}</tbody></table></div>}
    <TechMetrics metrics={metrics} trackId={trackId}/></>;
  if(trackId==='python')return <><p>События заказов (повторы сохранены): <code>{techDatasets.python.orderEvents.join(', ')}</code></p><p>Замеры времени до улучшений: {techDatasets.python.baselineMs.join(', ')} мс.</p></>;
  if(trackId==='javascript')return <><DataTable rows={techDatasets.javascript.sessions} caption="Сеансы и заказы по устройствам"/><DataTable rows={techDatasets.javascript.stock} caption="Учебные остатки"/></>;
  return <>{Object.entries(techDatasets.sql).map(([table,rows])=><details key={table} open={table==='orders'}><summary><code>{table}</code> · {rows.length} строк</summary><DataTable rows={rows}/></details>)}</>;
}
function History({history,trackId,withMetrics=false}:{history:TechReport[];trackId:TrackId;withMetrics?:boolean}){
  const track=tracks[trackId];
  return history.length?<div>{history.map(r=><details key={r.period}><summary>{track.period} {r.period} · {track.chapters.find((c,i)=>typeof r.chapter==='number'?i+1===r.chapter:c.id===r.chapter)?.title??'Отчёт'}</summary>
    <p>{r.feedback}</p>{r.grade&&<><p><strong>{r.grade.message}</strong></p><Preview data={r.grade.preview}/></>}{withMetrics&&<TechMetrics metrics={r.metrics} trackId={trackId}/>}
  </details>)}</div>:<p>Здесь появятся проверенные результаты.</p>;
}
function Section({title,children,sectionRef}:{title:string;children:ReactNode;sectionRef?:Ref<HTMLElement>}){
  return <section className="panel" ref={sectionRef}><div className="panel-heading"><h2>{title}</h2></div>{children}</section>;
}
type Props={world:TechWorldRecord;page:TechPage;posting:boolean;motion:boolean;paused?:boolean;grade?:Grade;advance:(decision:TechDecision)=>Promise<boolean>;onBrowse:()=>void};
export default function TechWorld({world,page,posting,motion,paused=false,grade,advance,onBrowse}:Props){
  const {state}=world, {trackId}=state;
  const track=tracks[trackId], ui=isMarketing(trackId)?{icon:'▥',area:'МАРКЕТИНГ',subtitle:track.title,theme:trackId}:isSpecialty(trackId)?{icon:'✦',area:'ПРОФЕССИОНАЛЬНЫЙ МИР',subtitle:track.title,theme:trackId}:trackLabels[trackId];
  const unit=track.chapters[state.chapter-1];
  const lab=unit?.lab;
  const [source,setSource,clearDraft]=useCampaignDraft(unit&&lab?.starter!==undefined?`${world.id}:${unit.id}`:'',lab?.starter??'');
  const [option,setOption]=useState('');
  const [showData,setShowData]=useState(false);
  const [showTheory,setShowTheory]=useState(true);
  const briefRef=useRef<HTMLElement>(null), dataRef=useRef<HTMLDetailsElement>(null), theoryRef=useRef<HTMLDetailsElement>(null);
  const latest=state.history[0];
  const finished=state.status!=='active';
  const needSource=!!lab&&['code','dom_task','sql_query'].includes(lab.kind);
  const sourceBytes=needSource?new TextEncoder().encode(source).length:0;
  function openScene(target:TechSceneTarget){
    let el:HTMLElement|null=briefRef.current;
    if(target==='data'){setShowData(true);el=dataRef.current;}
    if(target==='help'){setShowTheory(true);el=theoryRef.current;}
    el?.scrollIntoView?.({block:'nearest'});
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(paused||posting||finished||!option||needSource&&(!source.trim()||sourceBytes>4000))return;
    void advance({optionId:option,...(needSource?{source}: {})}).then(ok=>{if(ok&&needSource)clearDraft();});
  }
  if(page==='projects')return <Section title="Учебное портфолио"><p>{track.job} · {track.company}. Отчёты и результаты работы, не коммерческий опыт.</p><History history={state.history} trackId={trackId} withMetrics/></Section>;
  if(page==='skills')return <Section title="Навыки"><ol className="chapter-list">{track.chapters.map((c,i)=><li className="chapter-row" key={c.id}><span>{state.history.some(r=>r.chapter===i+1||r.chapter===c.id)?'✓':'◇'}</span><div><b>{c.title}</b><small>{c.skills.join(' · ')}</small></div></li>)}</ol></Section>;
  if(page==='achievements')return <Section title="Достижения"><dl className="status-grid"><div><dt>Первый рабочий шаг</dt><dd>{state.period?'Открыто':'Реши первую задачу'}</dd></div><div><dt>Все рабочие задачи</dt><dd>{finished?'Открыто':'Заверши эту кампанию'}</dd></div></dl></Section>;
  return <>
    <section className="panel world-hero" data-tech={ui.theme}><div className="panel-heading"><div><p className="eyebrow">{ui.icon} · {ui.area}</p><h1>{page==='tasks'?'Рабочие задачи':track.company}</h1></div><span className="week-badge">{track.period} {state.period}</span></div>
      <p>{track.job} · {ui.subtitle}</p><p>{track.target}</p>
      {page==='world'&&<div className="scene-wrap">{isMarketing(trackId)?<MarketingScene campaign={trackId} metrics={state.metrics} onInteract={openScene} reducedMotion={!motion}/>:isSpecialty(trackId)?<SpecialtyScene campaign={trackId} metrics={state.metrics} onInteract={openScene} reducedMotion={!motion}/>:<TechScene profession={trackId} metrics={state.metrics} onInteract={openScene} reducedMotion={!motion}/>}</div>}
      <TechMetrics metrics={state.metrics} trackId={trackId}/>
    </section>
    {latest&&<Section title={finished?'Итоги кампании':`Итоги: ${track.period.toLowerCase()} ${latest.period}`}>
      <p className="eyebrow">{decisions[latest.outcome]??'Рабочий результат'}</p><p>{latest.feedback}</p>{!finished&&state.crisis&&<p className="notice">Сейчас требуется восстановление показателей. Проверь данные перед следующим ходом.</p>}
      {latest.grade&&<><p><strong>{latest.grade.message}</strong></p><Preview data={latest.grade.preview}/></>}
      {finished&&<button className="gold-button" onClick={onBrowse}>Открыть карту профессий</button>}
    </Section>}
    {!finished && unit && <Section title={unit.title} sectionRef={briefRef}>
      <p className="eyebrow">ГЛАВА {state.chapter} ИЗ {track.chapters.length} · {unit.npc}</p><p>{unit.brief}</p>
      <details ref={theoryRef} open={showTheory} onToggle={e=>setShowTheory(e.currentTarget.open)}><summary>Совет наставника</summary><p>{unit.lesson}</p><p><strong>Навыки:</strong> {unit.skills.join(', ')}</p></details>
      <details ref={dataRef} open={showData} onToggle={e=>setShowData(e.currentTarget.open)}><summary>Учебные данные</summary><Dataset trackId={trackId} metrics={state.metrics} table={lab?.table}/></details>
      <form onSubmit={submit}>
        {needSource && lab?.language ? <>
          <h3>Практика: {lab.language==='html'?'HTML':lab.language==='sql'?'SQL':lab.language==='python'?'Python':'JavaScript'}</h3>
          {trackId==='sql'&&sqlCriteria[unit.id]&&<p><strong>Формат результата:</strong> {sqlCriteria[unit.id]}</p>}
          {lab.examples?.length?<details open><summary>Открытые примеры и критерии</summary><ul>{lab.examples.map((item,i)=><li key={i}>{item.input!==undefined&&<>Вход: <code style={{overflowWrap:'anywhere'}}>{JSON.stringify(item.input)}</code>. </>}Ожидается: <code style={{overflowWrap:'anywhere'}}>{typeof item.expected==='string'?item.expected:JSON.stringify(item.expected)}</code></li>)}</ul></details>:null}
          <Suspense fallback={<p aria-busy="true">Загружаем редактор…</p>}><Editor language={lab.language} source={source} onChange={setSource}/></Suspense>
          <p>{sourceBytes}/4000 байт. Черновик хранится в этом браузере. Рабочий ход применится только после серверной проверки. Код не исполняется на этой странице.</p>
          <button type="button" className="secondary-button" onClick={()=>setSource(lab.starter??'')} disabled={posting}>Вернуть шаблон</button>
        </>:lab?.prompt?<p>{lab.prompt}</p>:null}
        <fieldset style={{minInlineSize:0}}><legend>Рабочее решение</legend>{unit.choices.map((ch:{id:string;label:string})=><label className="form-field" key={ch.id}><span><input type="radio" name="tech-option" value={ch.id} checked={option===ch.id} onChange={()=>setOption(ch.id)} required/> {ch.label}</span></label>)}</fieldset>
        {grade&&!grade.passed&&<div className="notice" role="alert"><p>{grade.message}</p><p>Ход не применён. Исправь решение и попробуй снова.</p><Preview data={grade.preview}/></div>}
        {paused&&<p role="status" className="notice">Кампания на паузе. Можно подготовить решение, но отправить его получится только после возобновления.</p>}
        <button type="submit" className="gold-button" disabled={paused || posting || !option || (needSource&&(!source.trim()||sourceBytes>4000))}>{posting?'Проверяем…':needSource?'Проверить и применить':'Применить решение'}</button>
      </form>
    </Section>}
    <Section title="Главы кампании"><ol className="chapter-list">{track.chapters.map((c,i)=><li key={c.id} className="chapter-row" data-state={state.history.some(r=>r.chapter===i+1||r.chapter===c.id)?'passed':i+1===state.chapter?'current':'locked'}><span aria-hidden="true">{state.history.some(r=>r.chapter===i+1||r.chapter===c.id)?'✓':i+1===state.chapter?'▶':'◇'}</span><div><b>{i+1}. {c.title}</b><small>{c.skills.join(' · ')}</small></div></li>)}</ol></Section>
    <Section title="Журнал проекта"><History history={state.history} trackId={trackId} withMetrics/></Section>
  </>;
}
