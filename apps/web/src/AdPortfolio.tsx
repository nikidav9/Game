import { useState, type FormEvent } from 'react';
import './ad-portfolio.css';

const options = {
  audience:[['students','Студенты'],['office','Сотрудники офисов'],['neighbors','Жители района']],
  channel:[['social','Социальные сети'],['search','Поисковая реклама'],['local','Реклама рядом с кофейней'],['seo','SEO и карты']],
  offer:[['discount','Скидка на первый заказ'],['combo','Кофе + выпечка по одной цене'],['quality','Авторский кофе и сервис']],
  retention:[['none','Пока без программы'],['loyalty','Бонусная карта'],['personal','Персональные предложения']],
  strategy:[['balanced','Сбалансированная'],['growth','Больше охватов'],['profit','Фокус на прибыли'],['experiment','Проверка гипотезы'],['recover','Восстановление бюджета']],
} as const;
type OptionKey = keyof typeof options;
const optionLabel = (key:OptionKey,value:string) => options[key].find(([id])=>id===value)?.[1] ?? value;
const numeric = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const percent = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
const unit = (value:number|null|undefined,suffix='') => value==null?'—':numeric.format(value)+suffix;
type Comparison = {offer:string;impressions:number;clicks:number;conversions:number;cr:number|null;cost:number};
export type PortfolioLine = {id:string;name:string;audience:string;channel:string;offer:string;budget:number;active:boolean};
export type PortfolioDecision = {campaigns:PortfolioLine[];retention:string;strategy:string};
export type CampaignResult = {id:string;name:string;channel:string;active:boolean;spend:number;impressions:number;clicks:number;conversions:number;ctr:number|null;cpc:number|null;cpa:number|null;roas:number|null;attributedRevenue?:number;comparison?:Comparison[]|null};
export type DelayedCampaignResult = {id:string|null;name:string;spend:number;impressions:number;clicks:number;conversions:number;attributedRevenue:number};
export type DelayedSeoResult = DelayedCampaignResult;
type BreakdownProps = {results?:CampaignResult[];delayedResults?:DelayedCampaignResult[]};
type Props = BreakdownProps & {budget:number;paused?:boolean;pending?:boolean;disabled?:boolean;committed?:PortfolioDecision;onSubmit:(decision:PortfolioDecision)=>Promise<boolean>|boolean|void};
const starter = (id:string,name:string,budget:number):PortfolioLine => ({id,name,budget,audience:'students',channel:'social',offer:'combo',active:true});
const pct=(value:number|null)=>value==null?'—':percent.format(value);
function Select({label,kind,value,onChange}:{label:string;kind:OptionKey;value:string;onChange:(value:string)=>void}) {
  return <label>{label}<select value={value} onChange={event=>onChange(event.target.value)}>{options[kind].map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></label>;
}
export function CampaignBreakdown({results,delayedResults}:BreakdownProps) {
  if (!results?.length && !delayedResults?.length) return null;
  return <section className="ad-portfolio-report">
    <h3>Сравнение кампаний</h3>
    {!!results?.length && <div className="ad-portfolio-scroll" tabIndex={0} role="region" aria-label="Таблица сравнения кампаний">
      <table><caption className="ad-portfolio-caption">Результаты за отчётную неделю</caption><thead><tr>{['Кампания','Расходы','Показы','Клики','Визиты','CTR','CPC','CPA','ROAS'].map(text=><th key={text} scope="col">{text}</th>)}</tr></thead>
      <tbody>{results.map(row=><tr key={row.id}><th scope="row">{row.name}<small>{optionLabel('channel',row.channel)} · {row.active?'Активна':'На паузе'}</small></th><td>{unit(row.spend,' ₽')}</td><td>{unit(row.impressions)}</td><td>{unit(row.clicks)}</td><td>{unit(row.conversions)}</td><td>{pct(row.ctr)}</td><td>{unit(row.cpc,' ₽')}</td><td>{unit(row.cpa,' ₽')}</td><td>{unit(row.roas,'×')}</td></tr>)}</tbody></table>
    </div>}
    {results?.filter(row=>!!row.comparison?.length).map(row=><details key={row.id}><summary>A/B-тест: {row.name}</summary><ul>{row.comparison?.map((variant,i)=><li key={i}><strong>{i===0?'A':'B'} · {optionLabel('offer',variant.offer)}</strong>: {unit(variant.impressions)} показов, {unit(variant.clicks)} кликов, {unit(variant.conversions)} визитов, CR {pct(variant.cr)}, {unit(variant.cost,' ₽')} расходов.</li>)}</ul></details>)}
    {!!delayedResults?.length && <><h4>Отложенная отдача SEO</h4><p>Это результаты вложений прошлых недель, а не новые списания.</p><ul>{delayedResults.map((row,i)=><li key={row.id??i}>{row.name}: {unit(row.impressions)} показов, {unit(row.clicks)} кликов, {unit(row.conversions)} визитов, {unit(row.attributedRevenue,' ₽')} выручки.</li>)}</ul></>}
  </section>;
}
export default function AdPortfolio({budget,paused=false,pending=false,disabled=false,committed,results,delayedResults,onSubmit}:Props) {
  const cap=Math.max(0,Math.floor(budget));
  const [lines,setLines]=useState<PortfolioLine[]>(()=>committed?.campaigns.map(line=>({...line})) ?? [starter('campaign-1','Первая кампания',Math.min(cap,2500))]);
  const [retention,setRetention]=useState(committed?.retention??'none');
  const [strategy,setStrategy]=useState(committed?.strategy??'balanced');
  const [submitting,setSubmitting]=useState(false);
  const sum=lines.reduce((total,row)=>total+(row.active&&Number.isFinite(row.budget)?row.budget:0),0);
  const invalid=lines.some(row=>!row.name.trim()||!Number.isInteger(row.budget)||row.budget<0||row.budget>1_000_000_000);
  const update=(id:string,data:Partial<PortfolioLine>)=>setLines(current=>current.map(row=>row.id===id?{...row,...data}:row));
  const add=()=>setLines(current=>current.length>=4?current:[...current,starter(crypto.randomUUID(),'Кампания '+(current.length+1),0)]);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(invalid||sum>cap||pending||submitting||disabled||paused)return;
    setSubmitting(true);
    try { await onSubmit({campaigns:lines.map(row=>({...row,name:row.name.trim()})),retention,strategy}); }
    finally { setSubmitting(false); }
  }
  return <section className="ad-portfolio">
    <form onSubmit={submit} className="ad-portfolio-form">
      <p>Настройте до четырёх кампаний. Приостановленные строки сохраняются, но не расходуют бюджет. Изменения вступят в силу после подтверждения хода.</p>
      {lines.map((row,i)=><fieldset key={row.id} className="ad-portfolio-row">
        <legend>Кампания {i+1} · {row.active?'Активна':'На паузе'}</legend>
        <label>Название кампании {i+1}<input required maxLength={60} value={row.name} onChange={event=>update(row.id,{name:event.target.value})}/></label>
        <Select label={'Аудитория кампании '+(i+1)} kind="audience" value={row.audience} onChange={audience=>update(row.id,{audience})}/>
        <Select label={'Канал кампании '+(i+1)} kind="channel" value={row.channel} onChange={channel=>update(row.id,{channel})}/>
        <Select label={'Предложение кампании '+(i+1)} kind="offer" value={row.offer} onChange={offer=>update(row.id,{offer})}/>
        <label>Бюджет кампании {i+1}, ₽<input type="number" inputMode="numeric" min={0} max={1_000_000_000} step={1} required value={Number.isNaN(row.budget)?'':row.budget} onChange={event=>update(row.id,{budget:event.target.valueAsNumber})}/></label>
        <div className="ad-portfolio-actions"><button type="button" className="secondary-button" onClick={()=>update(row.id,{active:!row.active})}>{row.active?'Приостановить':'Возобновить'} кампанию {i+1}</button><button type="button" className="secondary-button" onClick={()=>setLines(current=>current.filter(line=>line.id!==row.id))}>Удалить кампанию {i+1}</button></div>
      </fieldset>)}
      <button type="button" className="secondary-button" disabled={lines.length>=4} onClick={add}>Добавить кампанию</button>
      <div className="ad-portfolio-row">
        <Select label="Удержание гостей" kind="retention" value={retention} onChange={setRetention}/>
        <Select label="Стратегия недели" kind="strategy" value={strategy} onChange={setStrategy}/>
      </div>
      {strategy==='experiment'&&<p>Для активных кампаний, кроме SEO, бюджет делится между двумя предложениями при одинаковой аудитории и канале.</p>}
      <p aria-live="polite"><strong>Активный бюджет: {unit(sum,' ₽')}</strong> из {unit(cap,' ₽')} {sum>cap&&'· Лимит превышен'}</p>
      {paused&&<p>Мир на паузе. Настройки можно редактировать, но ход станет доступен после возобновления мира.</p>}
      <button className="gold-button" type="submit" disabled={invalid||sum>cap||paused||pending||submitting||disabled}>Провести неделю с кампаниями</button>
    </form>
    <CampaignBreakdown results={results} delayedResults={delayedResults}/>
  </section>;
}
