import {useId,useState,type FormEvent,type ReactNode} from 'react';

export type AuthoredCampaign={id?:string;revisionId?:string;slug:string;title:string;revision:number;publishedAt?:string;episodes?:number};
type AuthoredSkill={id:string;title:string;period:number};
type Resources={budget?:number;trust?:number;reputation?:number};
const labels={budget:'Бюджет',trust:'Доверие',reputation:'Репутация'} as const;
const resourceFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0});
const signedFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0,signDisplay:'exceptZero'});
type AuthoredChoice={id:string;label:string;explanation?:string|null;locked?:boolean;requirement?:{itemId:string;title:string;min:number;count:number};requirementText?:string};
type InventoryItem={id:string;title:string;count:number};
type InventoryChange=InventoryItem&{delta:number};
type AuthoredEpisode={id:string;title:string;npc?:string;npcRole?:string|null;chapterLabel?:string|null;brief?:string|null;lesson?:string;terminal?:boolean;skills:string[];lab?:{kind:'decision';prompt?:string};choices:AuthoredChoice[]};
type AuthoredReport={period:number;chapter:string;choice:string;feedback:string;outcome:string;fromNode:string;toNode:string;fromTitle?:string;toTitle?:string;newSkills?:AuthoredSkill[];resourceEffects?:Resources;inventoryChanges?:InventoryChange[]};
export type AuthoredState={trackId:'authored';revisionId:string;slug:string;title:string;revision:number;period:number;chapter:string|number;
  currentNode:string;episode:AuthoredEpisode;status:'active'|'complete';metrics:{visitedNodes:number;learnedSkills:number;decisions:number;xp:number}&Resources;
  history:AuthoredReport[];report?:AuthoredReport|null;skillEvidence?:AuthoredSkill[];inventory?:InventoryItem[];initialInventoryChanges?:InventoryChange[]};
type Props={world:{id:string;version:number;state:AuthoredState};page:'world'|'tasks'|'projects'|'skills'|'achievements';posting:boolean;paused?:boolean;advance:(decision:{optionId:string})=>Promise<boolean>;onBrowse:()=>void};

const outcome:Record<string,string>={developing:'Выбран новый путь',recovery:'Разбор и повторная попытка',success:'Сценарий пройден'};
function resourceText(key:keyof Resources,value:number,signed=false){
  return (signed?signedFormat:resourceFormat).format(value)+(key==='budget'?' ₽':'');
}
function ResourceEffects({effects}:{effects?:Resources}){
  if(!effects)return null;
  const changes=(Object.keys(labels) as (keyof Resources)[]).flatMap(key=>typeof effects[key]==='number'&&effects[key]!==0?[labels[key]+': '+resourceText(key,effects[key]!,true)]:[]);
  return changes.length?<p><strong>Изменения:</strong> {changes.join(' · ')}</p>:null;
}
function Panel({title,children}:{title:string;children:ReactNode}){
  return <section className="panel"><div className="panel-heading"><h2>{title}</h2></div>{children}</section>;
}
const wrap={overflowWrap:'anywhere'} as const;
function InventoryChanges({changes}:{changes?:InventoryChange[]}){
  return changes?.length?<div style={wrap}><p><strong>Инвентарь изменился:</strong></p><ul>{changes.map(item=><li key={item.id}>{item.title}: {signedFormat.format(item.delta)} (теперь {resourceFormat.format(item.count)})</li>)}</ul></div>:null;
}
function Timeline({reports}:{reports:AuthoredReport[]}){
  return reports.length?<ol className="chapter-list">{reports.map(entry=><li className="chapter-row" key={entry.period}><span aria-hidden="true">✦</span><div style={{minWidth:0,...wrap}}><b>Ход {entry.period} · {outcome[entry.outcome]??'Решение принято'}</b>{entry.fromTitle&&entry.toTitle&&<p>{entry.fromTitle} → {entry.toTitle}</p>}<p>{entry.feedback}</p><ResourceEffects effects={entry.resourceEffects}/><InventoryChanges changes={entry.inventoryChanges}/>{!!entry.newSkills?.length&&<small>Навыки: {entry.newSkills.map(s=>s.title).join(', ')}</small>}</div></li>)}</ol>:<p>История появится после первого подтверждённого решения.</p>;
}
export default function AuthoredWorld({world,page,posting,paused=false,advance,onBrowse}:Props){
  const {state}=world,ep=state.episode;
  const hintId=useId();
  const [picked,setPicked]=useState<{worldId:string;period:number;node:string;choice:string}|null>(null);
  const currentChoice=picked?.worldId===world.id&&picked.period===state.period&&picked.node===ep.id&&ep.choices.some(c=>c.id===picked.choice&&c.locked!==true)?picked.choice:'';
  const finished=state.status==='complete'||ep.terminal;
  const latest=state.history[0]??state.report;
  const learned=[...new Set((state.skillEvidence??state.history.flatMap(r=>r.newSkills??[])).map(s=>s.title))];
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!paused&&!posting&&!finished&&currentChoice)void advance({optionId:currentChoice});
  }
  if(page==='projects')return <Panel title="Журнал авторского сценария"><p>{state.title} · Редакция {state.revision}. Результаты симуляции, не коммерческий опыт.</p><Timeline reports={state.history}/></Panel>;
  if(page==='skills')return <Panel title="Навыки сценария"><p>{state.title} · Редакция {state.revision}</p>{learned.length?<ul>{learned.map(s=><li key={s}>{s}</li>)}</ul>:<p>Подтверждённые навыки появятся после игровых решений.</p>}</Panel>;
  if(page==='achievements')return <Panel title="Достижения сценария"><dl className="status-grid"><div><dt>Первый выбор</dt><dd>{state.period?'Открыто':'Прими первое решение'}</dd></div><div><dt>Сценарий завершён</dt><dd>{finished?'Открыто':'Дойди до одной из концовок'}</dd></div></dl></Panel>;
  return <>
    <section className="panel world-hero"><div className="panel-heading"><div><p className="eyebrow">АВТОРСКИЙ УЧЕБНЫЙ СЦЕНАРИЙ</p><h1>{page==='tasks'?'Рабочая задача':state.title}</h1></div><span className="week-badge">Ход {state.period}</span></div>
      <p>Редакция {state.revision}. Этот мир сохраняет свою редакцию, даже если в каталоге выйдет новая.</p>
      <dl className="metric-grid"><div><dt>Посещённые эпизоды</dt><dd>{state.metrics.visitedNodes}</dd></div><div><dt>Изученные навыки</dt><dd>{state.metrics.learnedSkills}</dd></div><div><dt>Принятые решения</dt><dd>{state.metrics.decisions}</dd></div><div><dt>Опыт</dt><dd>{state.metrics.xp} XP</dd></div>{(Object.keys(labels) as (keyof Resources)[]).map(key=>typeof state.metrics[key]==='number'?<div key={key}><dt>{labels[key]}</dt><dd>{resourceText(key,state.metrics[key]!)}</dd></div>:null)}</dl>
    </section>
    {latest&&<Panel title={outcome[latest.outcome]??'Результат выбора'}><p>{latest.feedback}</p><ResourceEffects effects={latest.resourceEffects}/><InventoryChanges changes={latest.inventoryChanges}/>{!!latest.newSkills?.length&&<p><strong>Применённые навыки:</strong> {latest.newSkills.map(s=>s.title).join(', ')}</p>}</Panel>}
    <Panel title={ep.title}>
      {ep.chapterLabel&&<p className="muted" style={wrap}>Глава: {ep.chapterLabel}</p>}
      {ep.npc&&<p style={wrap}><strong>{ep.npc}</strong>{ep.npcRole&&<> · {ep.npcRole}</>}</p>}
      {ep.brief&&<><h3>Рабочая ситуация</h3><p style={{whiteSpace:'pre-wrap',...wrap}}>{ep.brief}</p></>}
      {ep.lesson&&<><h3>Материал эпизода</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{ep.lesson}</p></>}
      {!!ep.skills.length&&<p><strong>Навыки:</strong> {ep.skills.join(', ')}</p>}
      {finished?<><p>Ты дошёл до концовки этого маршрута. Начни новый мир или воспользуйся контрольной точкой, чтобы исследовать другую ветку.</p><button className="gold-button" onClick={onBrowse}>Открыть каталог сценариев</button></>:<form onSubmit={submit}>
        <fieldset style={{minInlineSize:0}}><legend>{ep.lab?.prompt||'Выбери дальнейший путь'}</legend>
          {ep.choices.map((ch,index)=>{
            const description=`${hintId}-choice-${index}`;
            const req=ch.requirement;
            const detail=req?`«${req.title}»: нужно ${resourceFormat.format(req.min)}, есть ${resourceFormat.format(req.count)}.`:ch.requirementText||'';
            return <div className="form-field" key={ch.id} style={wrap}>
             <label><span><input type="radio" name="authored-option" value={ch.id} checked={currentChoice===ch.id}
              onChange={()=>{if(ch.locked!==true)setPicked({worldId:world.id,period:state.period,node:ep.id,choice:ch.id})}}
              disabled={posting||ch.locked===true} aria-describedby={detail||ch.locked?description:undefined} required={ch.locked!==true}/> {ch.label}</span></label>
             {(detail||ch.locked)&&<small id={description}>{ch.locked?'Недоступно. ':''}{detail||'Сначала выполни условие перехода.'}</small>}
            </div>;
          })}
        </fieldset>
        {paused&&<p role="status" className="notice">Кампания на паузе. Выбрать ветку можно, но она откроется только после возобновления и подтверждённого хода.</p>}
        <button type="submit" className="gold-button" disabled={paused||posting||!currentChoice}>{posting?'Применяем…':'Принять решение'}</button>
      </form>}
    </Panel>
    {!!state.inventory?.length&&<Panel title="Инвентарь"><dl className="metric-grid" style={wrap}>{state.inventory.map(item=><div key={item.id}><dt>{item.title}</dt><dd>{resourceFormat.format(item.count)}</dd></div>)}</dl>{!state.period&&<InventoryChanges changes={state.initialInventoryChanges}/>}</Panel>}
    <Panel title="Ветка прохождения"><Timeline reports={state.history}/></Panel>
  </>;
}
