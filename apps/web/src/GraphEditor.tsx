import {useId,useState,type KeyboardEvent} from 'react';

type JsonObject=Record<string,unknown>;
type Node=JsonObject&{id:string;title:string};
type Skill=JsonObject&{id:string;title:string};
type Graph=JsonObject&{entry:string;nodes:Node[];skills:Skill[]};
type Props={value:JsonObject;onChange:(value:JsonObject)=>void;disabled?:boolean};
const validId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
const fields=[
 ['budget','Бюджет, ₽',50_000],['trust','Доверие',100],['reputation','Репутация',100],
] as const;
const object=(value:unknown):value is JsonObject=>!!value&&typeof value==='object'&&!Array.isArray(value);
const group=(value:unknown):value is (JsonObject&{id:string;title:string})[]=>
 Array.isArray(value)&&value.every(v=>object(v)&&typeof v.id==='string'&&typeof v.title==='string')&&new Set(value.map(v=>v.id)).size===value.length;
function isGraph(value:JsonObject):value is Graph{
 return typeof value.entry==='string'&&group(value.nodes)&&group(value.skills);
}
const items=(value:unknown)=>Array.isArray(value)?value.filter((v):v is string=>typeof v==='string'):[];
const renameRefs=(value:unknown,from:string,to:string)=>items(value).map(v=>v===from?to:v);
const blankTo=(value:unknown,fallback='')=>typeof value==='string'?value:fallback;
function freshId(type:string,candidates:readonly (Node|Skill)[]){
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
  <label>Идентификатор {kind}<input value={next} maxLength={63} autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} aria-describedby={error?help:undefined} onChange={event=>{setNext(event.target.value);setError('')}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();apply()}}}/></label>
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
 return <label>{label} <small>±{limit}</small><input type="text" inputMode="text" autoComplete="off" maxLength={8} value={raw} aria-invalid={invalid} aria-describedby={invalid?id:undefined} onChange={event=>{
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
export default function GraphEditor({value,onChange,disabled=false}:Props){
 const [nodeId,setNodeId]=useState(''),[skillId,setSkillId]=useState('');
 const [remove,setRemove]=useState<'node'|'skill'|null>(null),[status,setStatus]=useState('');
 if(!isGraph(value))return <p>В визуальный редактор можно загрузить граф с уникальными идентификаторами узлов и навыков. Проверь исходный JSON.</p>;
 const graph=value;
 const currentNode=graph.nodes.find(item=>item.id===nodeId)??graph.nodes[0];
 const currentSkill=graph.skills.find(item=>item.id===skillId)??graph.skills[0];
 const update=(patch:Partial<Graph>)=>{onChange({...graph,...patch});setStatus('')};
 const updateNode=(patch:Partial<Node>)=>update({nodes:graph.nodes.map(item=>item.id===currentNode.id?{...item,...patch}:item)});
 const updateSkill=(patch:Partial<Skill>)=>update({skills:graph.skills.map(item=>item.id===currentSkill.id?{...item,...patch}:item)});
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
  if(graph.nodes.some(item=>item.id===id))return 'Узел с таким идентификатором уже существует.';
  update({
   entry:graph.entry===prev?id:graph.entry,
   nodes:graph.nodes.map(item=>({...item,id:item.id===prev?id:item.id,...(item.next!==undefined?{next:renameRefs(item.next,prev,id)}:{})})),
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
  const nodes=graph.nodes.filter(item=>item.id!==id).map(item=>({...item,...(item.next!==undefined?{next:items(item.next).filter(next=>next!==id)}:{})}));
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
    <label>Реплика или описание <textarea rows={3} maxLength={5000} value={blankTo(currentNode.body)} onChange={event=>updateNode({body:event.target.value})}/></label>
    <label className="st-graph-toggle"><input type="checkbox" checked={currentNode.terminal===true} disabled={currentNode.terminal!==true&&items(currentNode.next).length>0} onChange={event=>updateNode({terminal:event.target.checked})}/> Финальный узел</label>
    {currentNode.terminal!==true&&items(currentNode.next).length>0&&<small>Чтобы сделать узел финальным, сначала убери переходы из него.</small>}
    {currentNode.terminal!==true||items(currentNode.next).length>0?<References key={'next-'+currentNode.id} title="Переходы из узла" addText="Добавить переход" value={items(currentNode.next)} choices={currentNode.terminal===true?[]:graph.nodes} onChange={next=>updateNode({next})}/>:null}
    <References key={'awards-'+currentNode.id} title="Навыки узла" addText="Привязать навык" value={items(currentNode.skills)} choices={graph.skills} onChange={skills=>updateNode({skills})}/>
    <Effects key={'node-effects-'+currentNode.id} node={currentNode} onChange={effects=>updateNode({effects})}/>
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
 </div>;
}
