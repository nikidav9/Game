import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {offlineCafeChapters,offlineCafeChoices,offlineCafeDecision,offlineCafeMaxWeeks,replayOfflineCafe} from '../../../content/offline-cafe-campaign.mjs';
import {district} from '../../../content/marketing.mjs';
import Scene from './Scene';
import './OfflineCafeCampaign.css';

type Report={week:number;title:string;feedback:string;competitiveEvent:string|null;visualChanges:string|null;
 metrics:{visitors:number;returning:number;spend:number;profit:number;cpa:number|null;romi:number|null;metricsNote:string;
 comparison:null|{offer:string;impressions:number;clicks:number;conversions:number;cr:number|null;cost:number}[]}};
type Forecast={totalProfit:number;badWeeks:number;risk:string};
type World=Omit<ReturnType<typeof replayOfflineCafe>,'history'|'forecast'>&{history:readonly Report[];forecast:Forecast|null};
type Snapshot={ids:string[];world:World;raw:string|null|undefined;warning:string};
const storageKey='skilltools-offline-cafe-campaign-v1';
const maxSavedChars=2048;
const knownChoices=new Set<string>(offlineCafeChoices.map(choice=>choice.id));
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0});
const count=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const money=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?rub.format(value):'—';
const number=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?count.format(value):'—';
const percent=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?number(value*100)+'%':'—';
const unsafeSave='Сохранение не читается. Кампания открыта с первой главы; исходная запись останется до нового хода или сброса.';
const storageUnavailable='Браузер не даёт сохранить кампанию. Играть можно в этой вкладке, но после закрытия ходы могут потеряться.';
const otherTab='Запись изменилась в другой вкладке. Ход рассчитан здесь, но сохранение из другой вкладки не перезаписано.';
const labels={
 audience:{students:'студенты',office:'офисные сотрудники',neighbors:'жители района'},
 channel:{social:'соцсети',search:'поиск',local:'местные площадки',seo:'карты и поиск (отложенный эффект)'},
 offer:{discount:'скидка',combo:'комбо',quality:'качественное зерно'},
 retention:{none:'без программы',loyalty:'программа лояльности',personal:'персональные предложения'},
};
function openSave():Snapshot{
 let raw:string|null|undefined;
 try{raw=window.localStorage.getItem(storageKey)}catch{
  return {ids:[],world:replayOfflineCafe([]),raw:undefined,warning:storageUnavailable};
 }
 if(raw===null)return {ids:[],world:replayOfflineCafe([]),raw,warning:''};
 try{
  if(raw.length>maxSavedChars)throw new Error('size');
  const ids:unknown=JSON.parse(raw);
  if(!Array.isArray(ids)||ids.length>offlineCafeMaxWeeks||!ids.every(id=>typeof id==='string'&&knownChoices.has(id)))throw new Error('invalid');
  return {ids,world:replayOfflineCafe(ids),raw,warning:''};
 }catch{return {ids:[],world:replayOfflineCafe([]),raw,warning:unsafeSave}}
}
function writeSave(previous:string|null|undefined,ids:string[]|null):Pick<Snapshot,'raw'|'warning'>{
 if(previous===undefined)return {raw:previous,warning:storageUnavailable};
 try{
  if(window.localStorage.getItem(storageKey)!==previous)return {raw:previous,warning:otherTab};
  if(ids===null){window.localStorage.removeItem(storageKey);return {raw:null,warning:''}}
  const raw=JSON.stringify(ids);
  window.localStorage.setItem(storageKey,raw);
  return {raw,warning:''};
 }catch{return {raw:previous,warning:storageUnavailable}}
}
function campaignEnding(world:World){
 if(world.status==='won')return world.ending==='second-location'?'Кофейня готова открыть вторую точку':'Кофейня вышла на устойчивый рост';
 if(world.status==='completed')return 'Кампания завершена: осторожный рост';
 if(world.week>=offlineCafeMaxWeeks)return 'Лимит офлайн-кампании достигнут';
 return null;
}
function OfflineReport({report}:{report:World['history'][number]}){
 const m=report.metrics;
 return <div className="st-oc-report">
  <p><strong>{report.title}</strong></p><p>{report.feedback}</p>
  {report.competitiveEvent&&<p>{report.competitiveEvent}</p>}
  {report.visualChanges&&<p>{report.visualChanges}</p>}
  <dl className="st-oc-numbers">
   <div><dt>Гости за неделю</dt><dd>{number(m.visitors)}</dd></div>
   <div><dt>Повторные визиты</dt><dd>{number(m.returning)}</dd></div>
   <div><dt>Расход на рекламу</dt><dd>{money(m.spend)}</dd></div>
   <div><dt>Прибыль недели</dt><dd>{money(m.profit)}</dd></div>
   <div><dt>Стоимость визита (CPA)</dt><dd>{money(m.cpa)}</dd></div>
   <div><dt>Окупаемость рекламы (ROMI)</dt><dd>{percent(m.romi)}</dd></div>
  </dl>
  <p>{m.metricsNote}</p>
  {!!m.comparison?.length&&<details><summary>Сравнение предложений A/B</summary><ul>{m.comparison.map((variant,index)=><li key={index}><b>{labels.offer[variant.offer as keyof typeof labels.offer]??variant.offer}</b>: {number(variant.impressions)} показов, {number(variant.clicks)} кликов, {number(variant.conversions)} визитов, CR {percent(variant.cr)}, расход {money(variant.cost)}.</li>)}</ul></details>}
 </div>;
}
export default function OfflineCafeCampaign(){
 const title=useId(),group=useId(),resetHeading=useId();
 const [session,setSession]=useState(openSave);
 const [selected,setSelected]=useState('');
 const [status,setStatus]=useState(''),[error,setError]=useState(''),[confirmReset,setConfirmReset]=useState(false);
 const resetFocus=useRef<HTMLHeadingElement>(null),resetButton=useRef<HTMLButtonElement>(null),resultFocus=useRef<HTMLParagraphElement>(null);
 const world=session.world,ending=campaignEnding(world),latest=world.history[0];
 const chapter=offlineCafeChapters.find(item=>item.id===world.chapter)??offlineCafeChapters[0];
 const ready=!ending&&world.status==='active'&&world.week<offlineCafeMaxWeeks;
 useEffect(()=>{if(confirmReset)resetFocus.current?.focus()},[confirmReset]);
 useEffect(()=>{if(status)resultFocus.current?.focus()},[status]);
 function advance(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!ready||confirmReset||!knownChoices.has(selected))return;
  setError('');
  try{
   const ids=[...session.ids,selected];
   const next=replayOfflineCafe(ids);
   const persist=writeSave(session.raw,ids);
   setSession({ids,world:next,...persist});
   setSelected('');
   setStatus(persist.warning?`Неделя ${next.week} рассчитана в этой вкладке.`:`Неделя ${next.week} рассчитана и сохранена на этом устройстве.`);
  }catch{setError('Не удалось рассчитать ход. Выбери другое решение или начни кампанию заново.')}
 }
 function cancelReset(){
  setConfirmReset(false);
  requestAnimationFrame(()=>resetButton.current?.focus());
 }
 function reset(){
  if(!confirmReset)return;
  const persist=writeSave(session.raw,null);
  setSession({ids:[],world:replayOfflineCafe([]),...persist});
  setConfirmReset(false);setSelected('');setError('');
  setStatus(persist.warning?'Кофейня начата заново в этой вкладке.':'Кофейня начата заново. Прежние локальные ходы удалены.');
 }
 return <section className="panel st-offline-cafe" aria-label="Локальная кампания кофейни «Зерно»">
  <div className="panel-heading">
   <div><p className="eyebrow">Локальная кампания · 6 глав</p><h2 id={title}>Кофейня «Зерно»</h2></div>
   <span className="week-badge" data-offline-cafe-week={world.week}>Неделя {world.week}</span>
  </div>
  <p>Сделай из районной кофейни устойчивый бизнес за {offlineCafeMaxWeeks} учебных недель или раньше. Кампания хранится только на этом устройстве, не синхронизируется с аккаунтом и не начисляет опыт.</p>
  <div className="st-oc-scene" aria-hidden="true"><Scene stage={world.stage} visitors={world.visitors} reducedMotion/></div>
  <dl className="st-oc-numbers" aria-label="Текущее состояние кофейни">
   <div><dt>Гости в день</dt><dd>{number(world.visitors)}</dd></div>
   <div><dt>Рекламный бюджет</dt><dd>{money(world.budget)}</dd></div>
   <div><dt>Прибыль последней недели</dt><dd>{world.week>0?money(world.profit):'—'}</dd></div>
   <div><dt>Доверие владельца</dt><dd>{number(world.trust)} / 100</dd></div>
  </dl>
  {session.warning&&<p className="st-oc-warning" role="status">{session.warning}</p>}
  {error&&<p className="st-oc-warning" role="alert">{error}</p>}
  {status&&<p className="st-oc-feedback" role="status" ref={resultFocus} tabIndex={-1}>{status}</p>}
  {latest&&<section aria-label="Итоги последней недели" className="st-oc-latest">
   <h3>Итоги недели {latest.week}</h3>
   <OfflineReport report={latest}/>
  </section>}
  {ending?<section className="st-oc-chapter" aria-label="Итог кампании">
   <h3>{ending}</h3>
   <p>{world.week>=offlineCafeMaxWeeks&&world.status==='active'?'Достигнут предел учебных недель. Попробуй другую стратегию в новой кампании.':
    world.status==='won'?'Цель достигнута в учебной модели. Можно начать заново и сравнить стратегии.':
    'Изучи отчёты, прежде чем запускать новую учебную кампанию.'}</p>
   <p>Накопленная прибыль: <strong>{money(world.cash)}</strong>.</p>
   {world.forecast&&<details><summary>Учебный прогноз на 12 недель</summary><p>Ожидаемая прибыль: <strong>{money(world.forecast.totalProfit)}</strong>. Убыточных недель: {number(world.forecast.badWeeks)}. Риск: {({low:'низкий',medium:'средний',high:'высокий'} as Record<string,string>)[world.forecast.risk]??'неопределён'}. Это модель, а не гарантированный результат.</p></details>}
  </section>:<section className="st-oc-chapter" aria-label="Текущая глава">
   <p className="eyebrow">Глава {chapter.id} из {offlineCafeChapters.length}</p>
   <h3>{chapter.title}</h3>
   <p><strong>{chapter.npc}:</strong> {chapter.brief}</p>
   <p>{chapter.objective}</p>
   <details><summary>Объяснение и пример</summary><p>{chapter.theory}</p><p>{chapter.example}</p></details>
   <details><summary>Районы и аудитория</summary><ul>{district.map(area=><li key={area.id}><b>{area.name}</b>: {area.profile} Средний чек: {money(area.averageCheck)}. Подходящее предложение: {area.bestOffer}.</li>)}</ul></details>
   {world.crisis&&<p className="st-oc-warning">Кофейня в кризисе. Лимит рекламы уменьшен до {money(world.adLimit)}. Можно восстановить поток гостей без увеличения расходов.</p>}
   {ready&&<form onSubmit={advance}>
    <fieldset disabled={confirmReset}>
     <legend>Выбери решение на неделю {world.week+1}</legend>
     <div className="st-oc-choices">{offlineCafeChoices.map(choice=>{
      const action=offlineCafeDecision(world,choice.id);
      return <label key={choice.id} className="st-oc-choice">
       <input type="radio" name={group} value={choice.id} checked={selected===choice.id} onChange={()=>setSelected(choice.id)}/>
       <span><strong>{choice.title}</strong><small>{money(action.budget)} · {labels.audience[action.audience as keyof typeof labels.audience]} · {labels.channel[action.channel as keyof typeof labels.channel]} · {labels.offer[action.offer as keyof typeof labels.offer]} · {labels.retention[action.retention as keyof typeof labels.retention]}</small></span>
      </label>;
     })}</div>
    </fieldset>
    <button type="submit" className="gold-button" disabled={!selected||confirmReset}>Провести неделю</button>
   </form>}
  </section>}
  {world.history.length>1&&<details className="st-oc-history"><summary>История недель ({world.history.length})</summary>
   <ol>{world.history.map(report=><li key={report.week}><details><summary>Неделя {report.week} · {report.title}</summary><OfflineReport report={report}/></details></li>)}</ol>
  </details>}
  {(session.ids.length>0||typeof session.raw==='string')&&!confirmReset&&<button type="button" ref={resetButton} className="secondary-button" onClick={()=>setConfirmReset(true)}>Начать заново</button>}
  {confirmReset&&<div className="st-oc-confirm" role="group" aria-labelledby={resetHeading}>
   <h3 id={resetHeading} tabIndex={-1} ref={resetFocus}>Сбросить локальную кампанию?</h3>
   <p>Ходы этой кофейни на устройстве будут удалены. Аккаунт и его миры не изменятся.</p>
   <button type="button" className="gold-button" onClick={reset}>Подтвердить сброс</button>{' '}
   <button type="button" className="secondary-button" onClick={cancelReset}>Отмена</button>
  </div>}
 </section>;
}
