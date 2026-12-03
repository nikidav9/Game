import {useEffect,useId,useMemo,useRef,useState,type ChangeEvent,type FormEvent} from 'react';
import './AdminPanel.css';
import GraphEditor from './GraphEditor';

type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type JsonObject=Record<string,unknown>;
type AdminRecord={id:string;slug:string;title:string;status:string;version:number;revision:number;authoredBy?:string;graph?:JsonObject;updatedAt?:string};
type Props={role:string;accountId:string;api:Api};
type View='content'|'analytics'|'audit';
type EditMode='visual'|'json';
type Action='submit'|'approve'|'reject'|'publish'|'archive';
const base='/admin';
const maxBytes=14_000;
const example={entry:'start',nodes:[{id:'start',title:'Начало',body:'Клиент рассказывает о проблеме.',next:['finish']},{id:'finish',title:'Финал',body:'Проверь, как сработало решение.',terminal:true}],skills:[]};
const statusLabel:Record<string,string>={draft:'Черновик',in_review:'На проверке',review:'На проверке',submitted:'На проверке',approved:'Одобрено',published:'Опубликовано',archived:'Архив',rejected:'На доработке'};
const roleLabel:Record<string,string>={admin:'Администратор',administrator:'Администратор',content_editor:'Редактор',editor:'Редактор',reviewer:'Рецензент',support:'Поддержка'};
const actionLabel:Record<Action,string>={submit:'Отправить на проверку',approve:'Одобрить',reject:'Вернуть на доработку',publish:'Опубликовать',archive:'В архив'};
const outputLabels:Record<string,string>={learningHints:'Всего открыто подсказок',recentDiagnostics:'Диагностики за 30 дней',dau:'Активные сегодня',wau:'Активные за 7 дней',mau:'Активные за 30 дней',retention:'Возвраты по когортам',day:'День возврата',mature:'Созревшие участники',returned:'Вернулись',rate:'Доля возврата',byTrack:'Воронка кампаний',track:'Кампания',started:'Начали',firstturn:'Сделали первый ход',firstTurn:'Сделали первый ход',completed:'Завершили',byChapter:'Активные главы',chapter:'Глава',active:'Миры',practiceAttempts:'Попытки практики за 30 дней',passedPractice:'Успешные попытки',activeFreePro:'Активный бесплатный Pro',days:'Период (дней)',registrations:'Регистрации за период',worldStarts:'Начатые миры за период',worldCompletions:'Завершённые миры за период',registeredUsers:'Всего пользователей',startedWorlds:'Всего начатых миров',completedWorlds:'Всего завершённых миров',items:'Записи',id:'Номер',action:'Действие',actorId:'Сотрудник',revisionId:'Редакция',version:'Версия',occurredAt:'Дата'};
const initial=()=>({slug:'',title:'',source:JSON.stringify(example,null,2)});
const obj=(x:unknown):x is JsonObject=>!!x&&typeof x==='object'&&!Array.isArray(x);
const key=(x:string)=>x.trim().toLowerCase().replace(/[ -]/g,'_');
const message=(x:unknown)=>x instanceof Error?x.message:'Запрос не выполнен.';
const display=(x:unknown)=>typeof x==='string'||typeof x==='number'||typeof x==='boolean'?String(x):'—';
function parseGraph(source:string):JsonObject{
 if(new TextEncoder().encode(source).length>256_000)throw new Error('Исходник графа слишком большой.');
 let value:unknown;
 try{value=JSON.parse(source)}catch{throw new Error('В графе ошибка формата JSON.')}
 if(!obj(value)||typeof value.entry!=='string'||!Array.isArray(value.nodes)||value.nodes.length===0||!Array.isArray(value.skills))throw new Error('Нужны entry, непустой массив nodes и массив skills.');
 if(new TextEncoder().encode(JSON.stringify(value)).length>maxBytes)throw new Error('Граф больше 14 КБ.');
 return value;
}
function asRecord(value:unknown):AdminRecord|null{
 if(obj(value)){
  for(const wrapper of ['content','revision','version','item','record'])if(obj(value[wrapper]))return asRecord(value[wrapper]);
  const id=value.id;
  const graph=value.graph;
  const status=value.status;
  const version=Number(value.version??value.lockVersion??value.revision);
  if((typeof id==='string'||typeof id==='number')&&typeof value.slug==='string'&&typeof value.title==='string'&&typeof status==='string'){
   return {id:String(id),slug:value.slug,title:value.title,status:key(status),version:Number.isInteger(version)?version:0,revision:Number(value.revision)||1,authoredBy:typeof value.authoredBy==='string'?value.authoredBy:undefined,graph:obj(graph)?graph:undefined,updatedAt:typeof value.updatedAt==='string'?value.updatedAt:undefined};
  }
 }
 return null;
}
function asList(value:unknown):AdminRecord[]{
 const result=Array.isArray(value)?value:obj(value)?['items','content','revisions','records'].map(n=>value[n]).find(Array.isArray)??[]:[];
 return result.map(asRecord).filter((x):x is AdminRecord=>!!x);
}
function getActions(role:string,status:string,isAuthor:boolean):Action[]{
 const admin=['admin','administrator'].includes(role);
 const edit=admin||isAuthor&&['content_editor','editor'].includes(role);
 const review=admin||role==='reviewer';
 if(['draft','rejected'].includes(status)&&edit)return ['submit'];
 if(['in_review','review','submitted'].includes(status)&&review&&!isAuthor)return ['approve','reject'];
 if(status==='approved'&&admin)return ['publish'];
 if(status==='published'&&admin)return ['archive'];
 return [];
}
const gateFormat=new Intl.NumberFormat('ru-RU');
function previewRequirement(from:JsonObject,to:string){
 if(!obj(from.requirements)||!Object.hasOwn(from.requirements,to))return null;
 const rule=from.requirements[to];
 return obj(rule)&&typeof rule.itemId==='string'&&typeof rule.min==='number'&&Number.isSafeInteger(rule.min)&&rule.min>=1&&rule.min<=10_000
  ?{valid:true as const,itemId:rule.itemId,min:rule.min}:{valid:false as const};
}
function previewStock(inventory:JsonObject[],byId:Map<string,JsonObject>,path:string[]){
 const clamp=(n:number)=>Math.max(0,Math.min(10_000,n));
 const stock=new Map(inventory.flatMap(item=>typeof item.id==='string'&&typeof item.initial==='number'&&Number.isSafeInteger(item.initial)?[[item.id,clamp(item.initial)] as const]:[]));
 const visited=new Set<string>();
 for(const id of path){
  if(visited.has(id))continue;
  visited.add(id);
  const node=byId.get(id);
  if(!node||!obj(node.itemEffects))continue;
  for(const [item,change] of Object.entries(node.itemEffects)){
   if(stock.has(item)&&typeof change==='number'&&Number.isSafeInteger(change)&&Math.abs(change)<=1000)stock.set(item,clamp(stock.get(item)!+change));
  }
 }
 return stock;
}
function GraphPreview({graph}:{graph:JsonObject}){
 const arrows=useId();
 const allNodes=Array.isArray(graph.nodes)?graph.nodes.filter(obj).filter(n=>typeof n.id==='string').slice(0,200):[];
 const byId=new Map(allNodes.map(node=>[String(node.id),node]));
 const nodes=allNodes.slice(0,40);
 const edges=nodes.flatMap(node=>(Array.isArray(node.next)?node.next:[]).filter((n):n is string=>typeof n==='string').map(to=>({from:node.id,to})));
 const ids=new Map(nodes.map((n,i)=>[String(n.id),i]));
 const links=edges.flatMap(e=>{
  const from=ids.get(String(e.from??''));
  const to=ids.get(String(e.to??''));
  return from!==undefined&&to!==undefined?[[from,to]]:[];
 });
 const origin=String(graph.entry??graph.start??graph.startNodeId??nodes[0]?.id??'');
 const [route,setRoute]=useState<string[]>([]);
 useEffect(()=>setRoute([]),[graph]);
 const current=byId.get(route.at(-1)??origin);
 const effects=current&&obj(current.effects)?current.effects:null;
 const resources={budget:'Бюджет',trust:'Доверие',reputation:'Репутация'};
 const npcs=Array.isArray(graph.npcs)?graph.npcs.filter(obj):[];
 const inventory=Array.isArray(graph.items)?graph.items.filter(obj):[];
 const npc=current?npcs.find(person=>person.id===current.npcId):undefined;
 const itemEffects=current&&obj(current.itemEffects)?current.itemEffects:null;
 const stock=previewStock(inventory,byId,[origin,...route]);
 const nextItems=current&&Array.isArray(current.next)?current.next.flatMap(id=>{
  if(typeof id!=='string')return [];
  const node=byId.get(id);
  if(!node)return [];
  const rule=previewRequirement(current,id);
  const title=rule?.valid?inventory.find(item=>item.id===rule.itemId)?.title:null;
  const count=rule?.valid?stock.get(rule.itemId)??0:0;
  const locked=!!rule&&(!rule.valid||!title||count<rule.min);
  const detail=rule?.valid&&title?`«${display(title)}»: нужно ${gateFormat.format(rule.min)}, есть ${gateFormat.format(count)}.`:
   rule?'Условие этого перехода некорректно.':'';
  return [{id,node,locked,detail}];
 }):[];

 const depth=new Map<number,number>();
 const front=ids.get(origin);
 if(front!==undefined)depth.set(front,0);
 for(let pass=0;pass<nodes.length;pass++){
  let changed=false;
  for(const [a,b] of links)if(depth.has(a)&&!depth.has(b)){depth.set(b,(depth.get(a)??0)+1);changed=true}
  if(!changed)break;
 }
 const columns=new Map<number,number>();
 const locations=nodes.map((_,i)=>{
  const column=depth.get(i)??0, position=columns.get(column)??0;
  columns.set(column,position+1);
  return [10+column*156,10+position*62];
 });
 const width=Math.max(300,...locations.map(([x])=>x+146)),height=Math.max(68,...locations.map(([,y])=>y+58));
 return <div className="st-admin-preview">
  <h4>Карта переходов</h4>
  {!nodes.length?<p>Нет узлов для предпросмотра.</p>:<>
   <div className="st-admin-graph" tabIndex={0} aria-label="Прокручиваемая схема переходов">
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
     <defs><marker id={arrows} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0 0l6 3-6 3z" fill="#ad90de"/></marker></defs>
     {links.slice(0,120).map(([a,b],i)=>{
      const [x,y]=locations[a], [u,v]=locations[b];
      const reverse=u<=x;
      const line=a===b?`M${x+112} ${y+9}l13 -8h10v25h-13`:reverse?`M${x+52} ${y+40}v10H${u+62}V${v+42}`:`M${x+123} ${y+20}H${x+140}V${v+20}H${u-3}`;
      const gated=previewRequirement(nodes[a],String(nodes[b].id));
      return <path key={i} d={line} fill="none" stroke={gated?'#ffbf6a':'#ad90de'} strokeWidth="1.5" strokeDasharray={gated?'3 2':undefined} markerEnd={`url(#${arrows})`}/>;
     })}
     {nodes.map((n,i)=>{
      const [x,y]=locations[i], label=display(n.title??n.id);
      return <g key={i}><title>{label}</title><rect x={x} y={y} width="122" height="40" rx="6" fill="#252641" stroke={n.id===origin?'#ffbf47':'#8674a9'}/><text x={x+8} y={y+23} fill="#f3e8d1" fontSize="11">{label.slice(0,17)}{label.length>17?'…':''}</text></g>;
     })}
    </svg>
   </div>
   {current&&<details><summary>Пробное прохождение</summary>
     <p>Проверка ветки не затрагивает сохранённые миры.</p>
     <h5>{display(current.title??current.id)}</h5>
     {typeof current.chapterLabel==='string'&&current.chapterLabel&&<p><b>Глава:</b> {current.chapterLabel}</p>}
     {npc&&typeof npc.name==='string'&&<p><b>Персонаж:</b> {npc.name}{typeof npc.role==='string'&&npc.role?' · '+npc.role:''}</p>}
     {typeof current.brief==='string'&&current.brief&&<p><b>Бриф:</b> {current.brief}</p>}
     {typeof current.body==='string'&&<p>{current.body}</p>}
     {effects&&<ul aria-label="Изменения ресурсов в узле">{Object.entries(resources).flatMap(([key,title])=>typeof effects[key]==='number'&&effects[key]!==0?[<li key={key}>{title}: {Number(effects[key])>0?'+':''}{String(effects[key])}{key==='budget'?' ₽':''}</li>]:[])}</ul>}
     {itemEffects&&Object.values(itemEffects).some(value=>typeof value==='number'&&value!==0)&&<><p>Запланированные изменения предметов при первом посещении:</p><ul aria-label="Изменения предметов в узле">{Object.entries(itemEffects).flatMap(([id,amount])=>typeof amount==='number'&&amount!==0?[<li key={id}>{display(inventory.find(item=>item.id===id)?.title??id)}: {amount>0?'+':''}{amount}</li>]:[])}</ul></>}
     {stock.size>0&&<><b>Инвентарь пробного прохождения</b><ul className="st-preview-inventory">{inventory.flatMap(item=>typeof item.id==='string'&&stock.has(item.id)?[<li key={item.id}>{display(item.title??item.id)}: {gateFormat.format(stock.get(item.id)!)}</li>]:[])}</ul></>}
     {current.terminal===true?<p>Финальный узел.</p>:nextItems.length===0?<p>Нет доступного перехода.</p>:
       <div className="st-preview-choices">{nextItems.map(({id,node,locked,detail},index)=>{
        const description=`${arrows}-prerequisite-${index}`;
        return <div key={id}><button type="button" className="secondary-button" aria-describedby={detail?description:undefined}
         disabled={locked||route.length>=80} onClick={()=>setRoute(previous=>previous===route?[...previous,id]:previous)}>Перейти: {display(node.title??id)}</button>
         {detail&&<small id={description}>{locked?'Недоступно. ':''}{detail}</small>}</div>;
       })}</div>}
     {route.length>0&&<p><button type="button" className="secondary-button" onClick={()=>setRoute([])}>Начать пробу заново</button></p>}
   </details>}
   <details><summary>Предпросмотр реплик ({nodes.length})</summary><ul>{nodes.map(n=><li key={String(n.id)}><b>{display(n.title??n.id)}</b>{typeof n.body==='string'&&<p>{n.body}</p>}</li>)}</ul></details>
   <details><summary>Переходы текстом ({links.length})</summary><ul>{links.length?links.slice(0,120).map(([a,b],i)=><li key={i}>{display(nodes[a].title??nodes[a].id)} → {display(nodes[b].title??nodes[b].id)}{previewRequirement(nodes[a],String(nodes[b].id))?' (с условием)':''}</li>):<li>В графе нет переходов.</li>}</ul></details>
  </>}
  <p>На карте показано до 40 узлов и 120 связей. Пунктир отмечает переходы с условиями. Правила публикации проверяет сервер.</p>
 </div>;
}
function OutputList({payload}:{payload:unknown}){
 if(Array.isArray(payload))return payload.length?<ul className="st-admin-output">{payload.map((value,i)=><li key={i}><OutputList payload={value}/></li>)}</ul>:<p>Записей пока нет.</p>;
 if(obj(payload))return Object.keys(payload).length?<dl className="st-admin-output">{Object.entries(payload).map(([label,value])=><div key={label}><dt>{outputLabels[label]??label}</dt><dd>{obj(value)||Array.isArray(value)?<OutputList payload={value}/>:display(value)}</dd></div>)}</dl>:<p>Данных пока нет.</p>;
 return <span>{display(payload)}</span>;
}
export default function AdminPanel({role,accountId,api}:Props){
 const currentRole=key(role);
 const canEdit=['admin','administrator','content_editor','editor'].includes(currentRole);
 const canAudit=['admin','administrator'].includes(currentRole);
 const canContent=canEdit||currentRole==='reviewer';
 const canAnalytics=['admin','administrator','support'].includes(currentRole);
 const [view,setView]=useState<View>(canContent?'content':'analytics');const [items,setItems]=useState<AdminRecord[]>([]);
 const [selected,setSelected]=useState<AdminRecord|null>(null);
 const [editor,setEditor]=useState(initial);const [creating,setCreating]=useState(false);
 const [editMode,setEditMode]=useState<EditMode>('visual');
 const [pending,setPending]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 const [issues,setIssues]=useState<string[]>([]);
 const [data,setData]=useState<unknown>(null),[confirm,setConfirm]=useState<Action|null>(null);
 const busy=useRef(false);
 const nextVersion=selected?.version;
 const isAuthor=!!selected&&selected.authoredBy===accountId;
 const editable=creating||(canEdit&&!!selected&&(canAudit||isAuthor)&&selected.status==='draft');
 const graphPreview=useMemo(()=>{
  try{return parseGraph(editor.source)} catch{return null}
 },[editor.source]);
 useEffect(()=>{
  let active=true;
  setError('');
  setData(null);
  void api<unknown>(view==='content'?base+'/content':base+'/'+view).then(result=>{
   if(active){if(view==='content')setItems(asList(result));else setData(result)}
  }).catch(reason=>{if(active)setError(message(reason))});
  return()=>{active=false};
 },[api,view]);
 async function act(work:()=>Promise<void>){
  if(busy.current)return;
  busy.current=true;setPending(true);setError('');setNote('');setIssues([]);
  try{await work()}catch(reason){setError(message(reason))}finally{busy.current=false;setPending(false)}
 }
 async function refresh(){setItems(asList(await api<unknown>(base+'/content')))}
 function fill(selectedRow:AdminRecord){
  setSelected(selectedRow);setCreating(false);setConfirm(null);setEditMode('visual');
  setEditor({slug:selectedRow.slug,title:selectedRow.title,source:selectedRow.graph?JSON.stringify(selectedRow.graph,null,2):''});
 }
 function choose(id:string){void act(async()=>{
  const row=asRecord(await api<unknown>(base+'/content/'+encodeURIComponent(id)));
  if(!row)throw new Error('Сервер не вернул запрошенную версию.');
  fill(row);
 })}
 function save(event:FormEvent<HTMLFormElement>){event.preventDefault();void act(async()=>{
  const graph=parseGraph(editor.source);
  const title=editor.title.trim();
  if(!title)throw new Error('Укажи название кампании.');
  const result=await (creating ? api<unknown>(base+'/content','POST',{slug:editor.slug.trim(),title,graph}):
    api<unknown>(base+'/content/'+encodeURIComponent(selected!.id),'PATCH',{title,graph,expectedVersion:nextVersion}));
  const row=asRecord(result);
  if(row)fill(row);else if(selected){const detail=asRecord(await api<unknown>(base+'/content/'+encodeURIComponent(selected.id)));if(detail)fill(detail)}
  setNote('Черновик сохранён.');
  await refresh();
 })}
 function transition(name:Action){void act(async()=>{
  if(!selected)return;
  const path=base+'/content/'+encodeURIComponent(selected.id);
  const result=await api<unknown>(path+'/'+name,'POST',{expectedVersion:nextVersion});
  const row=asRecord(result)??asRecord(await api<unknown>(path));
  if(row)fill(row);
  setConfirm(null);
  setNote(name==='publish'?'Опубликовано. Новые игроки видят эту редакцию в авторских сценариях. Уже начатые миры не изменились.':'Статус версии обновлён.');
  await refresh();
 })}
 async function importJson(event:ChangeEvent<HTMLInputElement>){
  const input=event.currentTarget,file=input.files?.[0];
  input.value='';
  if(!file)return;
  await act(async()=>{
   if(file.size>256_000)throw new Error('Файл слишком большой. Граф должен занимать не больше 14 КБ.');
   const content=await file.text();parseGraph(content);
   setEditor(draft=>({...draft,source:content}));setEditMode('visual');setConfirm(null);setNote('Граф загружен в редактор. Сохрани, чтобы создать новую версию.');
  });
 }
 function exportJson(){
  const url=URL.createObjectURL(new Blob([editor.source],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=(editor.slug||'campaign')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),500);
 }
 function verify(){void act(async()=>{
  const result=await api<{valid:boolean;issues:string[]}>(base+'/content/validate','POST',{graph:parseGraph(editor.source)});
  setIssues(Array.isArray(result.issues)?result.issues:[]);
  if(result.valid)setNote('Сюжетный граф прошёл проверку на сервере.');
 })}
 const selectedActions=selected?getActions(currentRole,selected.status,isAuthor):[];
 const hasUnsaved=editable&&(creating||selected?.title!==editor.title||(selected.graph&&JSON.stringify(selected.graph,null,2)!==editor.source));
 return <section className="panel st-admin" aria-label="Контентный кабинет">
  <div className="panel-heading"><div><p className="eyebrow">СЛУЖЕБНЫЙ РАЗДЕЛ</p><h2>Контентный кабинет</h2></div><span className="st-admin-pill">{roleLabel[currentRole]??role}</span></div>
  <p>Здесь хранятся и проверяются версии сценариев. Новая редакция доступна для старта. Уже начатые миры <b>остаются на своей редакции</b>.</p>
  <div className="st-admin-tabs" role="group" aria-label="Разделы кабинета">
   {canContent&&<button type="button" className="secondary-button" onClick={()=>setView('content')} aria-pressed={view==='content'} disabled={pending}>Сценарии</button>}
   {canAnalytics&&<button type="button" className="secondary-button" onClick={()=>setView('analytics')} aria-pressed={view==='analytics'} disabled={pending}>Аналитика</button>}
   {canAudit&&<button type="button" className="secondary-button" onClick={()=>setView('audit')} aria-pressed={view==='audit'} disabled={pending}>Журнал аудита</button>}
  </div>
  {note&&<p role="status" className="st-admin-note">{note}</p>}
  {error&&<p role="alert" className="st-admin-error">{error}</p>}
  {!!issues.length&&<ul className="st-admin-error st-admin-issues" role="alert">{issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>}
  {view==='content'?<div className="st-admin-workspace">
   <section aria-label="Сценарии" className="st-admin-list">
    <h3>Версии сценариев</h3><button type="button" className="secondary-button" disabled={pending} onClick={()=>void act(refresh)}>Обновить список</button>
    {canEdit&&<button type="button" className="secondary-button" disabled={pending} onClick={()=>{setCreating(true);setSelected(null);setEditor(initial());setEditMode('visual');setConfirm(null);setError('');setNote('')}}>Новый черновик</button>}
    {!items.length&&<p>Нет сценариев для просмотра.</p>}
    <ul>{items.map(row=><li key={row.id}><button type="button" disabled={pending} aria-current={selected?.id===row.id?'true':undefined} onClick={()=>choose(row.id)}><b>{row.title}</b><small>{row.slug} · {statusLabel[row.status]??row.status} · редакция {row.revision}</small></button></li>)}</ul>
   </section>
   {(creating||selected)&&<section aria-label="Редактор сценария" className="st-admin-editor">
    <h3>{creating?'Новая кампания':selected?.title}</h3>
    {selected&&<p>{statusLabel[selected.status]??selected.status} · версия {selected.version}</p>}
    <form onSubmit={save}>
     <label>Идентификатор <input name="slug" value={editor.slug} readOnly={!creating||pending} maxLength={64} pattern={'[a-z0-9][a-z0-9\\-]{1,63}'} placeholder="coffee-intro" required onChange={event=>setEditor({...editor,slug:event.target.value})}/></label>
     <label>Название <input name="title" value={editor.title} readOnly={!editable||pending} maxLength={160} required onChange={event=>setEditor({...editor,title:event.target.value})}/></label>
     {editable&&<div className="st-admin-tabs" role="group" aria-label="Режим редактора графа">
      <button type="button" className="secondary-button" disabled={pending} aria-pressed={editMode==='visual'} onClick={()=>setEditMode('visual')}>Визуальный редактор</button>
      <button type="button" className="secondary-button" disabled={pending} aria-pressed={editMode==='json'} onClick={()=>setEditMode('json')}>Исходный JSON</button>
     </div>}
     {editable&&editMode==='visual'?graphPreview?
      <GraphEditor key={selected?selected.id+':'+selected.version:'new'} value={graphPreview} disabled={pending} onChange={graph=>{setEditor(previous=>({...previous,source:JSON.stringify(graph,null,2)}));setConfirm(null);setIssues([]);setNote('')}}/>:
      <p className="st-admin-error" role="alert">Граф не читается. Исправь его в режиме «Исходный JSON» или импортируй рабочий файл.</p>:
      <label>Сюжетный граф в JSON <textarea name="graph" rows={10} value={editor.source} readOnly={!editable||pending} spellCheck={false} onChange={event=>{setEditor({...editor,source:event.target.value});setConfirm(null);setIssues([]);setNote('')}}/></label>}
     <div className="st-admin-tabs">
      {editable&&<><label className="st-admin-import">Импорт JSON <input type="file" accept=".json,application/json" onChange={importJson} disabled={pending}/></label><button type="submit" className="gold-button" disabled={pending||!graphPreview}>Сохранить черновик</button></>}
      {graphPreview&&<><button type="button" className="secondary-button" disabled={pending} onClick={verify}>Проверить граф</button><button type="button" className="secondary-button" disabled={pending} onClick={exportJson}>Экспорт JSON</button></>}
     </div>
    </form>
    {graphPreview?<GraphPreview graph={graphPreview}/>:<p>Для предпросмотра нужен корректный JSON с узлами.</p>}
    {selected?.status==='submitted'&&isAuthor&&<p>Проверить эту редакцию должен другой сотрудник.</p>}
    {selectedActions.length>0&&<div className="st-admin-workflow">
     <h4>Смена статуса</h4>
     {hasUnsaved&&<p>Сохрани изменения перед сменой статуса.</p>}
     <div className="st-admin-tabs">{selectedActions.map(name=><button type="button" className="secondary-button" key={name} disabled={pending||Boolean(hasUnsaved)} onClick={()=>setConfirm(name)}>{actionLabel[name]}</button>)}</div>
     {confirm&&<div className="st-admin-confirm"><p>{actionLabel[confirm]} версию {selected?.version}? {confirm==='publish'?'Игровые миры останутся прежними.':''}</p><button type="button" className="gold-button" disabled={pending||Boolean(hasUnsaved)} onClick={()=>transition(confirm)}>Подтвердить</button> <button type="button" className="secondary-button" disabled={pending} onClick={()=>setConfirm(null)}>Отмена</button></div>}
    </div>}
   </section>}
  </div>:<section aria-label={view==='analytics'?'Аналитика':'Журнал аудита'}>{data!==null&&<OutputList payload={data}/>}</section>}
 </section>;
}
