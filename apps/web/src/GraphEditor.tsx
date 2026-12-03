import {useId,useState,type KeyboardEvent} from 'react';

type JsonObject=Record<string,unknown>;
type Node=JsonObject&{id:string;title:string};
type Skill=JsonObject&{id:string;title:string};
type Npc=JsonObject&{id:string;name:string;role?:string};
type Item=JsonObject&{id:string;title:string;initial:number};
type Graph=JsonObject&{entry:string;nodes:Node[];skills:Skill[];npcs?:Npc[];items?:Item[]};
type Props={value:JsonObject;onChange:(value:JsonObject)=>void;disabled?:boolean};
const validId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
const fields=[
 ['budget','Бюджет, ₽',50_000],['trust','Доверие',100],['reputation','Репутация',100],
] as const;
const object=(value:unknown):value is JsonObject=>!!value&&typeof value==='object'&&!Array.isArray(value);
const group=(value:unknown):value is (JsonObject&{id:string;title:string})[]=>
 Array.isArray(value)&&value.every(v=>object(v)&&typeof v.id==='string'&&typeof v.title==='string')&&new Set(value.map(v=>v.id)).size===value.length;
function isGraph(value:JsonObject):value is Graph{
 return typeof value.entry==='string'&&group(value.nodes)&&group(value.skills)&&
  (value.npcs===undefined||(Array.isArray(value.npcs)&&value.npcs.every(v=>object(v)&&typeof v.id==='string'&&typeof v.name==='string')&&new Set(value.npcs.map(v=>v.id)).size===value.npcs.length))&&
  (value.items===undefined||(group(value.items)&&value.items.every(v=>typeof v.initial==='number')));
}
const items=(value:unknown)=>Array.isArray(value)?value.filter((v):v is string=>typeof v==='string'):[];
const renameRefs=(value:unknown,from:string,to:string)=>items(value).map(v=>v===from?to:v);
const blankTo=(value:unknown,fallback='')=>typeof value==='string'?value:fallback;
function freshId(type:string,candidates:readonly {id:string}[]){
 const taken=new Set(candidates.map(x=>x.id));
 let index=1;
 while(taken.has(type+'-'+index))index++;
 return type+'-'+index;
}
function Identifier({id,kind,rename}:{id:string;kind:string;rename:(id:string)=>string|null}){
 const [next,setNext]=useState(id),[error,setError]=useState('');
 const help=useId();
 const apply=()=>{
  const desired=next.trim();
  if(desired===id)return;
  if(!validId.test(desired)){setError('Используй 1–63 латинские буквы, цифры, дефис или подчёркивание. Первый знак — буква или цифра.');return}
  const failure=rename(desired);
  if(failure)setError(failure);
 };
 return <div className="st-graph-id">
  <label>{'Идентификатор '+kind}<input aria-label={'Идентификатор '+kind} value={next} maxLength={63} autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} aria-describedby={error?help:undefined} onChange={event=>{setNext(event.target.value);setError('')}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();apply()}}}/></label>
  <button type="button" className="secondary-button" disabled={next.trim()===id} onClick={apply}>Изменить идентификатор {kind}</button>
  {error&&<p id={help} role="alert" className="st-graph-inline-error">{error}</p>}
 </div>;
}
function References({title,addText,value,choices,onChange,disabled=false}:{title:string;addText:string;value:string[];choices:(Node|Skill)[];onChange:(value:string[])=>void;disabled?:boolean}){
 const [pick,setPick]=useState('');
 const available=choices.filter(item=>!value.includes(item.id));
 const pickExists=available.some(item=>item.id===pick);
 const add=()=>{if(pickExists){onChange([...value,pick]);setPick('')}};
 const keyDown=(event:KeyboardEvent<HTMLSelectElement>)=>{if(event.key==='Enter'&&pickExists){event.preventDefault();add()}};
 return <div className="st-graph-reference">
  <h5>{title}</h5>
  {value.length>0?<ul>{value.map((id,i)=>{
   const item=choices.find(candidate=>candidate.id===id);
   return <li key={id+'-'+i}><span>{item?.title||id} <small>({id})</small></span><button type="button" className="secondary-button" aria-label={'Убрать: '+title+' — '+(item?.title||id)+' ('+id+')'} disabled={disabled} onClick={()=>onChange(value.filter((_,index)=>index!==i))}>Убрать</button></li>;
  })}</ul>:<p>Пока ничего не добавлено.</p>}
  {available.length>0&&!disabled&&<div className="st-graph-inline">
   <label>{addText}<select value={pickExists?pick:''} onChange={event=>setPick(event.target.value)} onKeyDown={keyDown}>
    <option value="">Выбери вариант</option>
    {available.map(item=><option key={item.id} value={item.id}>{item.title||item.id} ({item.id})</option>)}
   </select></label>
   <button type="button" className="secondary-button" disabled={!pickExists} onClick={add}>{addText}</button>
  </div>}
 </div>;
}
function EffectAmount({label,limit,value,onChange}:{label:string;limit:number;value:unknown;onChange:(amount:number|null)=>void}){
 const [draft,setDraft]=useState<string|null>(null);
 const raw=draft??(typeof value==='number'?String(value):'');
 const invalid=draft!==null&&draft!=='-';
 const id=useId();
 return <label>{label} <small>±{limit}</small><input type="text" inputMode="text" autoComplete="off" maxLength={8} value={raw} aria-label={label} aria-invalid={invalid} aria-describedby={invalid?id:undefined} onChange={event=>{
  const next=event.target.value;
  if(!next){setDraft(null);onChange(null);return}
  const amount=Number(next);
  if(/^-?[0-9]+$/.test(next)&&Number.isSafeInteger(amount)&&Math.abs(amount)<=limit){setDraft(null);onChange(amount)}
  else setDraft(next);
 }} onBlur={()=>{if(draft==='-')setDraft(null)}}/>
 {invalid&&<small id={id} role="alert" className="st-graph-inline-error">Введи целое число в указанном диапазоне. Изменение ещё не применено.</small>}</label>;
}
function Effects({node,onChange}:{node:Node;onChange:(effects:JsonObject)=>void}){
 const values=object(node.effects)?node.effects:{};
 return <div className="st-graph-effects">
  <h5>Изменения ресурсов при входе в узел</h5>
  <p>Пустое поле ничего не меняет. Отрицательное число уменьшает ресурс.</p>
  <div className="st-graph-effect-fields">{fields.map(([field,label,limit])=><EffectAmount key={field} label={label} limit={limit} value={values[field]} onChange={amount=>{
   if(amount!==null){onChange({...values,[field]:amount});return}
   const copy={...values};delete copy[field];onChange(copy);
  }}/>)}</div>
 </div>;
}
function InitialAmount({item,onChange}:{item:Item;onChange:(amount:number)=>void}){
 const [draft,setDraft]=useState<string|null>(null);
 const help=useId();
 return <label>Начальное количество<input type="text" inputMode="numeric" autoComplete="off" maxLength={5} value={draft??String(item.initial)} aria-invalid={draft!==null} aria-describedby={help} onChange={event=>{
  const raw=event.target.value;
  const amount=Number(raw);
  if(/^\d+$/.test(raw)&&Number.isSafeInteger(amount)&&amount>=0&&amount<=10_000){setDraft(null);onChange(amount)}else setDraft(raw);
 }} onBlur={()=>{if(draft==='')setDraft(null)}}/>
 <small id={help} role={draft!==null?'alert':undefined} className={draft!==null?'st-graph-inline-error':undefined}>{draft!==null?'Изменение не сохранено: введи целое число от 0 до 10 000.':'Целое число от 0 до 10 000.'}</small></label>;
}
function InventoryEffects({node,items,onChange}:{node:Node;items:Item[];onChange:(effects:JsonObject)=>void}){
 const values=object(node.itemEffects)?node.itemEffects:{};
 const byId=new Set(items.map(item=>item.id));
 const invalid=Object.keys(values).filter(id=>!byId.has(id));
 function drop(id:string){const copy={...values};delete copy[id];onChange(copy);}
 return <div className="st-graph-effects">
  <h5>Изменения предметов при входе в узел</h5>
  {items.length>0?<p>Предметы меняются при первом посещении. Пустое поле не меняет количество, знак минус уменьшает его.</p>:<p>Сначала добавь предмет в кампанию.</p>}
  {items.length>0&&<div className="st-graph-effect-fields">{items.map(item=><EffectAmount key={item.id} label={'Изменение: '+item.title} limit={1000} value={Object.hasOwn(values,item.id)?values[item.id]:undefined} onChange={amount=>{if(amount===null)drop(item.id);else onChange({...values,[item.id]:amount});}}/>)}</div>}
  {invalid.length>0&&<ul className="st-graph-missing">{invalid.map(id=><li key={id}><span>Не найден предмет «{id}».</span> <button type="button" className="secondary-button" onClick={()=>drop(id)}>Убрать изменение {id}</button></li>)}</ul>}
 </div>;
}
function replaceRequirements(node:Node,entries:[string,unknown][]){
 return {...node,requirements:entries.length?Object.fromEntries(entries):undefined};
}
function renameRequirementDestination(node:Node,previous:string,next?:string){
 if(!object(node.requirements)||!Object.hasOwn(node.requirements,previous))return node;
 return replaceRequirements(node,Object.entries(node.requirements).flatMap(([target,rule])=>
  target!==previous?[[target,rule]]:next?[[next,rule]]:[]));
}
function rewriteRequirementItem(node:Node,previous:string,next?:string){
 if(!object(node.requirements))return node;
 const entries=Object.entries(node.requirements);
 if(!entries.some(([,rule])=>object(rule)&&rule.itemId===previous))return node;
 return replaceRequirements(node,entries.flatMap(([target,rule])=>
  !object(rule)||rule.itemId!==previous?[[target,rule]]:next?[[target,{...rule,itemId:next}]]:[]));
}
function RequirementFields({rule,inventory,onSave}:{rule:unknown;inventory:Item[];onSave:(itemId:string,min:number)=>void}){
 const initial=object(rule)?rule:{};
 const [item,setItem]=useState(blankTo(initial.itemId)),[amount,setAmount]=useState(typeof initial.min==='number'?String(initial.min):'1');
 const help=useId();
 const min=Number(amount);
 const minValid=/^\d{1,5}$/.test(amount)&&Number.isSafeInteger(min)&&min>=1&&min<=10_000;
 const itemValid=inventory.some(entry=>entry.id===item);
 const save=()=>{if(itemValid&&minValid)onSave(item,min)};
 return <div className="st-graph-requirement-fields">
  <label>Предмет для перехода <select value={item} onChange={event=>setItem(event.target.value)}>
   <option value="">Выбери предмет</option>
   {item&&!itemValid&&<option value={item}>Не найден предмет ({item})</option>}
   {inventory.map(entry=><option key={entry.id} value={entry.id}>{entry.title||entry.id} ({entry.id})</option>)}
  </select></label>
  <label>Минимум предметов <input value={amount} inputMode="numeric" autoComplete="off" maxLength={5} aria-invalid={!minValid} aria-describedby={help} onChange={event=>setAmount(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();save()}}}/><small id={help} className={minValid?undefined:'st-graph-inline-error'}>Целое число от 1 до 10 000.</small></label>
  <button type="button" className="secondary-button" disabled={!itemValid||!minValid} onClick={save}>Установить условие</button>
 </div>;
}
function TransitionRequirements({node,nodes,inventory,onChange}:{node:Node;nodes:Node[];inventory:Item[];onChange:(requirements:JsonObject)=>void}){
 const raw=object(node.requirements)?node.requirements:{};
 const destinations=items(node.next).filter(id=>nodes.some(n=>n.id===id));
 const [pick,setPick]=useState('');
 const selected=destinations.includes(pick)?pick:destinations[0]??'';
 const rules=Object.entries(raw);
 function drop(id:string){onChange(Object.fromEntries(rules.filter(([target])=>target!==id)))}
 return <div className="st-graph-reference st-graph-requirements">
  <h5>Условия переходов</h5>
  <p>Переход открывается, когда у игрока есть нужное количество предметов. Они не расходуются. Из каждого узла оставь путь к одной из концовок без условий.</p>
  {rules.length>0&&<ul>{rules.map(([target,rule])=>{
   const title=nodes.find(entry=>entry.id===target)?.title||target;
   const itemId=object(rule)&&typeof rule.itemId==='string'?rule.itemId:'';
   const item=inventory.find(entry=>entry.id===itemId);
   const min=object(rule)&&typeof rule.min==='number'?rule.min:null;
   const valid=destinations.includes(target)&&!!item&&min!==null&&Number.isSafeInteger(min)&&min>=1&&min<=10_000;
   return <li key={target}><span><b>{title}</b>: {valid?`${item?.title||itemId}, не менее ${min}`:'Некорректное условие'}</span><button type="button" className="secondary-button" aria-label={'Убрать условие: '+title+' ('+target+')'} onClick={()=>drop(target)}>Убрать условие</button></li>;
  })}</ul>}
  {!destinations.length?<p>Сначала добавь исходящий переход.</p>:!inventory.length?<p>Сначала добавь предмет в кампанию.</p>:<>
   <label>Переход к узлу <select value={selected} onChange={event=>setPick(event.target.value)}>
    {destinations.map(id=><option key={id} value={id}>{nodes.find(entry=>entry.id===id)?.title||id} ({id})</option>)}
   </select></label>
   <RequirementFields key={selected+'|'+JSON.stringify(Object.hasOwn(raw,selected)?raw[selected]:null)} rule={Object.hasOwn(raw,selected)?raw[selected]:null} inventory={inventory} onSave={(itemId,min)=>onChange({...raw,[selected]:{itemId,min}})}/>
  </>}
 </div>;
}
export default function GraphEditor({value,onChange,disabled=false}:Props){
 const [nodeId,setNodeId]=useState(''),[skillId,setSkillId]=useState(''),[npcId,setNpcId]=useState(''),[itemId,setItemId]=useState('');
 const [remove,setRemove]=useState<'node'|'skill'|'npc'|'item'|null>(null),[status,setStatus]=useState('');
 if(!isGraph(value))return <p>В визуальный редактор можно загрузить граф с уникальными идентификаторами узлов, навыков, персонажей и предметов. Проверь исходный JSON.</p>;
 const graph=value;
 const npcs=graph.npcs??[], inventory=graph.items??[];
 const currentNode=graph.nodes.find(item=>item.id===nodeId)??graph.nodes[0];
 const currentSkill=graph.skills.find(item=>item.id===skillId)??graph.skills[0];
 const currentNpc=npcs.find(npc=>npc.id===npcId)??npcs[0];
 const currentItem=inventory.find(item=>item.id===itemId)??inventory[0];
 const update=(patch:Partial<Graph>)=>{onChange({...graph,...patch});setStatus('')};
 const updateNode=(patch:Partial<Node>)=>update({nodes:graph.nodes.map(item=>item.id===currentNode.id?{...item,...patch}:item)});
 const updateSkill=(patch:Partial<Skill>)=>update({skills:graph.skills.map(item=>item.id===currentSkill.id?{...item,...patch}:item)});
 const updateNpc=(patch:Partial<Npc>)=>update({npcs:npcs.map(npc=>npc.id===currentNpc.id?{...npc,...patch}:npc)});
 const updateItem=(patch:Partial<Item>)=>update({items:inventory.map(item=>item.id===currentItem.id?{...item,...patch}:item)});
 function addNpc(){
  const id=freshId('npc',npcs);
  update({npcs:[...npcs,{id,name:'Новый персонаж'}]});
  setNpcId(id);setRemove(null);setStatus('Персонаж «'+id+'» добавлен. Выбери его в нужном узле.');
 }
 function addItem(){
  const id=freshId('item',inventory);
  update({items:[...inventory,{id,title:'Новый предмет',initial:0}]});
  setItemId(id);setRemove(null);setStatus('Предмет «'+id+'» добавлен.');
 }
 function renameNpc(id:string):string|null{
  const prev=currentNpc.id;
  if(npcs.some(npc=>npc.id===id)||graph.nodes.some(node=>node.npcId===id))return 'Этот идентификатор уже используется персонажем или ссылкой в узле. Убери конфликтующую ссылку.';
  update({npcs:npcs.map(npc=>npc.id===prev?{...npc,id}:npc),nodes:graph.nodes.map(node=>node.npcId===prev?{...node,npcId:id}:node)});
  setNpcId(id);setStatus('Идентификатор персонажа и ссылки в узлах обновлены.');return null;
 }
 function rewriteItemEffect(node:Node,prev:string,next?:string){
  if(!object(node.itemEffects)||!Object.hasOwn(node.itemEffects,prev))return node;
  const effects={...node.itemEffects};
  const amount=effects[prev];
  delete effects[prev];
  if(next)effects[next]=amount;
  return {...node,itemEffects:Object.keys(effects).length?effects:undefined};
 }
 function renameItem(id:string):string|null{
  const prev=currentItem.id;
  if(inventory.some(item=>item.id===id)||graph.nodes.some(node=>object(node.itemEffects)&&Object.hasOwn(node.itemEffects,id)))
   return 'Этот идентификатор уже используется предметом или изменением в узле. Убери конфликтующую ссылку.';
  update({items:inventory.map(item=>item.id===prev?{...item,id}:item),nodes:graph.nodes.map(node=>rewriteRequirementItem(rewriteItemEffect(node,prev,id),prev,id))});
  setItemId(id);setStatus('Идентификатор предмета, эффекты и условия переходов обновлены.');return null;
 }
 function removeNpc(){
  const id=currentNpc.id;
  const next=npcs.filter(npc=>npc.id!==id);
  update({npcs:next,nodes:graph.nodes.map(node=>node.npcId===id?{...node,npcId:undefined}:node)});
  setNpcId(next[0]?.id??'');setRemove(null);setStatus('Персонаж удалён. В узлах без персонажа остаётся наставник.');
 }
 function removeItem(){
  const id=currentItem.id;
  const next=inventory.filter(item=>item.id!==id);
  update({items:next,nodes:graph.nodes.map(node=>rewriteRequirementItem(rewriteItemEffect(node,id),id))});
  setItemId(next[0]?.id??'');setRemove(null);setStatus('Предмет, его эффекты и условия удалены из черновика.');
 }
 function addNode(){
  const id=freshId('node',graph.nodes);
  update({nodes:[...graph.nodes,{id,title:'Новый узел',body:'',next:[]}]});
  setNodeId(id);setRemove(null);setStatus('Узел «'+id+'» добавлен. Укажи, какие переходы ведут в него и из него.');
 }
 function addSkill(){
  const id=freshId('skill',graph.skills);
  update({skills:[...graph.skills,{id,title:'Новый навык',requires:[]}]});
  setSkillId(id);setRemove(null);setStatus('Навык «'+id+'» добавлен.');
 }
 function renameNode(id:string):string|null{
  const prev=currentNode.id;
  if(graph.nodes.some(item=>item.id===id||object(item.requirements)&&Object.hasOwn(item.requirements,id)))return 'Этот идентификатор уже используется узлом или условием перехода.';
  update({
   entry:graph.entry===prev?id:graph.entry,
   nodes:graph.nodes.map(item=>renameRequirementDestination({...item,id:item.id===prev?id:item.id,...(item.next!==undefined?{next:renameRefs(item.next,prev,id)}:{})},prev,id)),
  });
  setNodeId(id);setStatus('Идентификатор узла и все ссылки на него обновлены.');return null;
 }
 function renameSkill(id:string):string|null{
  const prev=currentSkill.id;
  if(graph.skills.some(item=>item.id===id))return 'Навык с таким идентификатором уже существует.';
  update({
   nodes:graph.nodes.map(item=>({...item,...(item.skills!==undefined?{skills:renameRefs(item.skills,prev,id)}:{})})),
   skills:graph.skills.map(item=>({...item,id:item.id===prev?id:item.id,...(item.requires!==undefined?{requires:renameRefs(item.requires,prev,id)}:{})})),
  });
  setSkillId(id);setStatus('Идентификатор навыка и все ссылки на него обновлены.');return null;
 }
 function removeNode(){
  if(!currentNode||graph.nodes.length<2)return;
  const id=currentNode.id;
  const nodes=graph.nodes.filter(item=>item.id!==id).map(item=>renameRequirementDestination({...item,...(item.next!==undefined?{next:items(item.next).filter(next=>next!==id)}:{})},id));
  const newEntry=graph.entry===id?nodes[0].id:graph.entry;
  update({nodes,entry:newEntry});
  setNodeId(nodes[0].id);setRemove(null);setStatus('Узел и ссылки на него удалены.'+(graph.entry===id?' Входным стал «'+newEntry+'».':''));
 }
 function removeSkill(){
  if(!currentSkill)return;
  const id=currentSkill.id;
  const skills=graph.skills.filter(item=>item.id!==id).map(item=>({...item,...(item.requires!==undefined?{requires:items(item.requires).filter(need=>need!==id)}:{})}));
  const nodes=graph.nodes.map(item=>({...item,...(item.skills!==undefined?{skills:items(item.skills).filter(skill=>skill!==id)}:{})}));
  update({skills,nodes});
  setSkillId(skills[0]?.id??'');setRemove(null);setStatus('Навык и ссылки на него удалены.');
 }
 return <div className="st-graph-editor" aria-label="Визуальный редактор графа">
  {status&&<p role="status" className="st-graph-status">{status}</p>}
  <fieldset disabled={disabled}>
   <legend>Узлы сценария</legend>
   <div className="st-graph-inline">
    <label>Редактируемый узел <select value={currentNode?.id??''} onChange={event=>{setNodeId(event.target.value);setRemove(null)}}>{graph.nodes.map(item=><option key={item.id} value={item.id}>{item.title||item.id} ({item.id})</option>)}</select></label>
    <button type="button" className="secondary-button" disabled={graph.nodes.length>=200} onClick={addNode}>Добавить узел</button>
   </div>
   <label>Входной узел <select value={graph.entry} onChange={event=>update({entry:event.target.value})}>{!graph.nodes.some(item=>item.id===graph.entry)&&<option value={graph.entry}>Не найден входной узел</option>}{graph.nodes.map(item=><option key={item.id} value={item.id}>{item.title||item.id} ({item.id})</option>)}</select></label>
   {currentNode&&<>
    <Identifier key={'node-id-'+currentNode.id} id={currentNode.id} kind="узла" rename={renameNode}/>
    <label>Название узла <input maxLength={160} value={currentNode.title} onChange={event=>updateNode({title:event.target.value})}/></label>
    <label>Метка главы <input maxLength={120} value={blankTo(currentNode.chapterLabel)} onChange={event=>updateNode({chapterLabel:event.target.value.trim()?event.target.value:undefined})}/></label>
    <label>Персонаж узла <select value={blankTo(currentNode.npcId)} onChange={event=>updateNode({npcId:event.target.value||undefined})}>
     <option value="">Наставник по умолчанию</option>
     {typeof currentNode.npcId==='string'&&!npcs.some(npc=>npc.id===currentNode.npcId)&&<option value={currentNode.npcId}>Не найден персонаж ({currentNode.npcId})</option>}
     {npcs.map(npc=><option key={npc.id} value={npc.id}>{npc.name||npc.id} ({npc.id})</option>)}
    </select></label>
    <label>Бриф эпизода <textarea rows={2} maxLength={1200} value={blankTo(currentNode.brief)} onChange={event=>updateNode({brief:event.target.value||undefined})}/></label>
    <label>Реплика или описание <textarea rows={3} maxLength={5000} value={blankTo(currentNode.body)} onChange={event=>updateNode({body:event.target.value})}/></label>
    <label className="st-graph-toggle"><input type="checkbox" checked={currentNode.terminal===true} disabled={currentNode.terminal!==true&&items(currentNode.next).length>0} onChange={event=>updateNode({terminal:event.target.checked})}/> Финальный узел</label>
    {currentNode.terminal!==true&&items(currentNode.next).length>0&&<small>Чтобы сделать узел финальным, сначала убери переходы из него.</small>}
    {currentNode.terminal!==true||items(currentNode.next).length>0?<References key={'next-'+currentNode.id} title="Переходы из узла" addText="Добавить переход" value={items(currentNode.next)} choices={currentNode.terminal===true?[]:graph.nodes} onChange={next=>{
     const entries=object(currentNode.requirements)?Object.entries(currentNode.requirements).filter(([id])=>next.includes(id)):null;
     updateNode({next,...(entries?{requirements:entries.length?Object.fromEntries(entries):undefined}:{})});
    }}/>:null}
    {currentNode.terminal!==true||object(currentNode.requirements)?<TransitionRequirements key={'rules-'+currentNode.id} node={currentNode} nodes={graph.nodes} inventory={inventory} onChange={requirements=>updateNode({requirements:Object.keys(requirements).length?requirements:undefined})}/>:null}
    <References key={'awards-'+currentNode.id} title="Навыки узла" addText="Привязать навык" value={items(currentNode.skills)} choices={graph.skills} onChange={skills=>updateNode({skills})}/>
    <Effects key={'node-effects-'+currentNode.id} node={currentNode} onChange={effects=>updateNode({effects})}/>
    <InventoryEffects key={'node-items-'+currentNode.id} node={currentNode} items={inventory} onChange={itemEffects=>updateNode({itemEffects:Object.keys(itemEffects).length?itemEffects:undefined})}/>
    <button type="button" className="secondary-button" disabled={graph.nodes.length<2} onClick={()=>setRemove('node')}>Удалить узел</button>
    {remove==='node'&&<div className="st-admin-confirm"><p>Удалить «{currentNode.title||currentNode.id}» и переходы в него из черновика?</p><button type="button" className="secondary-button" onClick={removeNode}>Подтвердить удаление узла</button> <button type="button" className="secondary-button" onClick={()=>setRemove(null)}>Отмена</button></div>}
   </>}
  </fieldset>
  <fieldset disabled={disabled}>
   <legend>Навыки сценария</legend>
   <div className="st-graph-inline">
    {currentSkill&&<label>Редактируемый навык <select value={currentSkill.id} onChange={event=>{setSkillId(event.target.value);setRemove(null)}}>{graph.skills.map(item=><option key={item.id} value={item.id}>{item.title||item.id} ({item.id})</option>)}</select></label>}
    <button type="button" className="secondary-button" disabled={graph.skills.length>=200} onClick={addSkill}>Добавить навык</button>
   </div>
   {currentSkill&&<>
    <Identifier key={'skill-id-'+currentSkill.id} id={currentSkill.id} kind="навыка" rename={renameSkill}/>
    <label>Название навыка <input maxLength={160} value={currentSkill.title} onChange={event=>updateSkill({title:event.target.value})}/></label>
    <References key={'prereqs-'+currentSkill.id} title="Требуемые навыки" addText="Добавить требуемый навык" value={items(currentSkill.requires)} choices={graph.skills.filter(item=>item.id!==currentSkill.id)} onChange={requires=>updateSkill({requires})}/>
    <button type="button" className="secondary-button" onClick={()=>setRemove('skill')}>Удалить навык</button>
    {remove==='skill'&&<div className="st-admin-confirm"><p>Удалить «{currentSkill.title||currentSkill.id}» и ссылки на него из черновика?</p><button type="button" className="secondary-button" onClick={removeSkill}>Подтвердить удаление навыка</button> <button type="button" className="secondary-button" onClick={()=>setRemove(null)}>Отмена</button></div>}
   </>}
  </fieldset>
  <fieldset disabled={disabled}>
   <legend>Персонажи сценария</legend>
   <div className="st-graph-inline">
    {currentNpc&&<label>Редактируемый персонаж <select value={currentNpc.id} onChange={event=>{setNpcId(event.target.value);setRemove(null)}}>{npcs.map(npc=><option key={npc.id} value={npc.id}>{npc.name||npc.id} ({npc.id})</option>)}</select></label>}
    <button type="button" className="secondary-button" disabled={npcs.length>=200} onClick={addNpc}>Добавить персонажа</button>
   </div>
   {currentNpc&&<>
    <Identifier key={'npc-id-'+currentNpc.id} id={currentNpc.id} kind="персонажа" rename={renameNpc}/>
    <label>Имя персонажа <input maxLength={160} value={currentNpc.name} onChange={event=>updateNpc({name:event.target.value})}/></label>
    <label>Роль персонажа <input maxLength={160} value={blankTo(currentNpc.role)} onChange={event=>updateNpc({role:event.target.value.trim()?event.target.value:undefined})}/></label>
    <button type="button" className="secondary-button" onClick={()=>setRemove('npc')}>Удалить персонажа</button>
    {remove==='npc'&&<div className="st-admin-confirm"><p>Удалить «{currentNpc.name||currentNpc.id}» и его ссылки из черновика?</p><button type="button" className="secondary-button" onClick={removeNpc}>Подтвердить удаление персонажа</button> <button type="button" className="secondary-button" onClick={()=>setRemove(null)}>Отмена</button></div>}
   </>}
  </fieldset>
  <fieldset disabled={disabled}>
   <legend>Предметы кампании</legend>
   <div className="st-graph-inline">
    {currentItem&&<label>Редактируемый предмет <select value={currentItem.id} onChange={event=>{setItemId(event.target.value);setRemove(null)}}>{inventory.map(item=><option key={item.id} value={item.id}>{item.title||item.id} ({item.id})</option>)}</select></label>}
    <button type="button" className="secondary-button" disabled={inventory.length>=200} onClick={addItem}>Добавить предмет</button>
   </div>
   {currentItem&&<>
    <Identifier key={'item-id-'+currentItem.id} id={currentItem.id} kind="предмета" rename={renameItem}/>
    <label>Название предмета <input maxLength={160} value={currentItem.title} onChange={event=>updateItem({title:event.target.value})}/></label>
    <InitialAmount key={'item-count-'+currentItem.id} item={currentItem} onChange={initial=>updateItem({initial})}/>
    <button type="button" className="secondary-button" onClick={()=>setRemove('item')}>Удалить предмет</button>
    {remove==='item'&&<div className="st-admin-confirm"><p>Удалить «{currentItem.title||currentItem.id}» вместе с его эффектами и условиями переходов из черновика?</p><button type="button" className="secondary-button" onClick={removeItem}>Подтвердить удаление предмета</button> <button type="button" className="secondary-button" onClick={()=>setRemove(null)}>Отмена</button></div>}
   </>}
  </fieldset>
 </div>;
}
