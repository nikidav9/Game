import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import './ModerationPanel.css';

type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Props={caseId:string;role:string;api:Api;disabled?:boolean};
type Restriction={id:string;caseId:string;reason:string;createdAt:string;expiresAt:string};
type Event={id:string;action:'apply'|'revoke';reason:string;createdAt:string;actorId:string;caseId:string};
type Snapshot={eligible:boolean;allowedHours:number[];restriction:Restriction|null;history:Event[]};
type Prepared={operation:'apply';reason:string;durationHours:number}|{operation:'revoke';reason:string;id:string;expiresAt:string};
const durations=new Map<number,string>([[1,'1 час'],[24,'1 день (24 часа)'],[72,'3 дня (72 часа)'],[168,'7 дней (168 часов)']]);
const dateFormatter=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});
const minReason=8,maxReason=500;
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const formatDate=(s:string)=>{const date=new Date(s);return Number.isNaN(date.getTime())?'Время неизвестно':dateFormatter.format(date)};
const errorText=(error:unknown)=>error instanceof Error&&error.message!=='Failed to fetch'?error.message:'Не удалось получить подтверждение от сервера. Обнови состояние перед повтором.';
const normalize=(reason:string)=>reason.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/gu,' ').trim();
const length=(text:string)=>Array.from(text).length;
function decode(value:unknown):Snapshot{
 if(!object(value)||typeof value.eligible!=='boolean'||!Array.isArray(value.allowedHours)||!Array.isArray(value.history))throw new Error('Состояние ограничения не подтверждено сервером.');
 const validRestriction=(row:unknown):row is Restriction=>object(row)&&['id','caseId','reason','createdAt','expiresAt'].every(key=>typeof row[key]==='string')&&!Number.isNaN(Date.parse(String(row.expiresAt)));
 if(value.restriction!==null&&!validRestriction(value.restriction))throw new Error('Сервер не подтвердил данные ограничения.');
 const eligibleHours=[...new Set(value.allowedHours.filter((hour):hour is number=>typeof hour==='number'&&durations.has(hour)))];
 const history=value.history.filter((row):row is Event=>object(row)&&(row.action==='apply'||row.action==='revoke')&&['id','caseId','reason','createdAt','actorId'].every(key=>typeof row[key]==='string')).slice(0,100);
 return {eligible:value.eligible,allowedHours:eligibleHours,restriction:value.restriction,history};
}
function RestrictionPanel({caseId,api,disabled=false}:Props){
 const title=useId(),reasonHelp=useId(),confirmTitle=useId();
 const route='/admin/support/cases/'+encodeURIComponent(caseId)+'/game-restriction';
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [pending,setPending]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 const [reason,setReason]=useState(''),[hours,setHours]=useState<number|null>(null);
 const [prepared,setPrepared]=useState<Prepared|null>(null);
 const alive=useRef(false),busy=useRef(false),sequence=useRef(0);
 const confirmationHeading=useRef<HTMLHeadingElement>(null),reasonField=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{if(prepared)confirmationHeading.current?.focus()},[prepared]);
 function cancel(){
  setPrepared(null);
  requestAnimationFrame(()=>{if(alive.current)reasonField.current?.focus()});
 }
 async function lookup(){
  const result=decode(await api<unknown>(route));
  return result;
 }
 function fill(result:Snapshot){
  setSnapshot(result);
  setHours(current=>current!==null&&result.allowedHours.includes(current)?current:result.allowedHours[0]??null);
 }
 async function refresh(){
  if(busy.current)return;
  const version=++sequence.current;
  setPending(true);setError('');setNote('');setPrepared(null);setSnapshot(null);
  try{
   const result=await lookup();
   if(alive.current&&version===sequence.current)fill(result);
  }catch(error){if(alive.current&&version===sequence.current)setError(errorText(error))}
  finally{if(alive.current&&version===sequence.current)setPending(false)}
 }
 useEffect(()=>{
  alive.current=true;
  void refresh();
  return()=>{alive.current=false;sequence.current++};
 },[api,route]);
 const active=snapshot?.restriction??null,allowed=snapshot?.allowedHours??[];
 const cleanReason=normalize(reason),reasonLength=length(cleanReason);
 const reasonValid=reasonLength>=minReason&&reasonLength<=maxReason;
 const durationValid=hours!==null&&allowed.includes(hours);
 const applies=snapshot?.eligible&&!active&&allowed.length>0;
 const revokes=snapshot?.eligible&&!!active;
 function prepare(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(pending||disabled||busy.current||!reasonValid)return;
  setError('');setNote('');
  if(active&&revokes)setPrepared({operation:'revoke',id:active.id,expiresAt:active.expiresAt,reason:cleanReason});
  else if(applies&&durationValid&&hours!==null)setPrepared({operation:'apply',durationHours:hours,reason:cleanReason});
 }
 async function commit(){
  if(!prepared||pending||disabled||busy.current)return;
  const command=prepared,version=++sequence.current;
  busy.current=true;setPending(true);setError('');setNote('');
  try{
   const current=await lookup();
   if(!alive.current||version!==sequence.current)return;
   fill(current);
   if(!current.eligible)throw new Error('Действие больше недоступно для этого обращения.');
   if(command.operation==='apply'&&(current.restriction||!current.allowedHours.includes(command.durationHours)))throw new Error('Состояние изменилось. Проверь актуальные данные и подготовь запрос заново.');
   if(command.operation==='revoke'&&current.restriction?.id!==command.id)throw new Error('Подтверждённое ограничение уже изменилось. Проверь актуальные данные.');
   const result=command.operation==='apply'
    ?decode(await api<unknown>(route,'POST',{reason:command.reason,durationHours:command.durationHours}))
    :decode(await api<unknown>(route+'/revoke','POST',{reason:command.reason,expectedRestrictionId:command.id}));
   if(!alive.current||version!==sequence.current)return;
   const confirmed=command.operation==='apply'?Boolean(result.restriction):result.restriction===null;
   if(!confirmed)throw new Error('Сервер не подтвердил итоговое состояние. Обнови данные.');
   fill(result);setReason('');
   setNote(command.operation==='apply'?'Игровые действия ограничены. Сервер подтвердил изменение.':'Ограничение снято. Сервер подтвердил изменение.');
  }catch(error){
   if(alive.current&&version===sequence.current){
    setError(errorText(error));
    try{const latest=await lookup();if(alive.current&&version===sequence.current)fill(latest)}
    catch{if(alive.current&&version===sequence.current)setSnapshot(null)}
   }
  }finally{
   busy.current=false;
   if(alive.current&&version===sequence.current){setPrepared(null);setPending(false)}
  }
 }
 return <section className="st-moderation" aria-labelledby={title} aria-busy={pending}>
  <h4 id={title}>Ограничение игровых действий</h4>
  <p>Ограничение временно блокирует действия, которые меняют игровой прогресс. Вход, просмотр, поддержка и экспорт данных остаются доступными. Аккаунт не удаляется, роль не меняется.</p>
  {note&&<p role="status" className="st-moderation-status">{note}</p>}
  {error&&<p role="alert" className="st-moderation-error">{error}</p>}
  {!snapshot&&pending&&<p>Проверяем состояние…</p>}
  {!snapshot&&!pending&&<p>Актуальное состояние не подтверждено. Изменения недоступны до обновления.</p>}
  {snapshot&&<>
   <dl className="st-moderation-grid">
    <div><dt>Состояние</dt><dd className={active?'state-active':'state-idle'}><strong>{active?'Ограничение действует':'Активного ограничения нет'}</strong></dd></div>
    {active&&<div><dt>Окончание</dt><dd><time dateTime={active.expiresAt}>{formatDate(active.expiresAt)}</time></dd></div>}
   </dl>
   {active&&active.caseId!==caseId&&<p>Ограничение назначено из другого обращения этого же владельца.</p>}
   {active&&<p className="st-moderation-reason"><strong>Причина:</strong> <bdi>{active.reason}</bdi></p>}
   {!snapshot.eligible&&<p>Для владельца этого обращения менять ограничение нельзя.</p>}
   {snapshot.eligible&&!active&&!allowed.length&&<p>Допустимые сроки не подтверждены. Применить ограничение нельзя.</p>}
   {(applies||revokes)&&<form onSubmit={prepare}>
    <label>{active?'Причина снятия ограничения':'Причина ограничения'}<textarea ref={reasonField} rows={3} name="moderation-reason" maxLength={1000} value={reason} disabled={pending||disabled||!!prepared} aria-describedby={reasonHelp} aria-invalid={reasonLength>maxReason} required onChange={event=>setReason(event.target.value)}/></label>
    <small id={reasonHelp}>Служебное обоснование для аудита: от {minReason} до {maxReason} знаков. Не указывай пароли и лишние персональные данные. {reasonLength}/{maxReason}</small>
    {!active&&<label>Срок ограничения<select required name="moderation-duration" value={hours??''} disabled={pending||disabled||!!prepared} onChange={event=>setHours(Number(event.target.value))}>
     {!durationValid&&<option value="">Выбери срок</option>}
     {allowed.map(hour=><option key={hour} value={hour}>{durations.get(hour)}</option>)}
    </select></label>}
    {!prepared&&<div className="st-moderation-actions"><button type="submit" className="secondary-button" disabled={pending||disabled||!reasonValid||!active&&!durationValid}>{active?'Подготовить снятие':'Подготовить ограничение'}</button></div>}
   </form>}
   {prepared&&<div className="st-moderation-confirm" role="group" aria-labelledby={confirmTitle}>
    <h5 id={confirmTitle} ref={confirmationHeading} tabIndex={-1}>{prepared.operation==='apply'?'Подтверди временное ограничение':'Подтверди снятие ограничения'}</h5>
    <dl className="st-moderation-grid">
     <div><dt>Кого затронет</dt><dd>Владельца открытого обращения</dd></div>
     <div><dt>{prepared.operation==='apply'?'Срок':'Окончание текущего ограничения'}</dt><dd>{prepared.operation==='apply'?durations.get(prepared.durationHours):formatDate(prepared.expiresAt)}</dd></div>
    </dl>
    <p className="st-moderation-reason"><strong>Причина:</strong> <bdi>{prepared.reason}</bdi></p>
    <div className="st-moderation-actions">
     <button type="button" className="gold-button" disabled={pending||disabled} onClick={()=>void commit()}>{prepared.operation==='apply'?'Подтвердить ограничение':'Подтвердить снятие'}</button>
     <button type="button" className="secondary-button" disabled={pending||disabled} onClick={cancel}>Отмена</button>
    </div>
   </div>}
   {!!snapshot.history.length&&<details>
    <summary>Журнал модерации ({snapshot.history.length})</summary>
    <ol className="st-moderation-audit">{snapshot.history.map(item=><li key={item.id}>
     <strong>{item.action==='apply'?'Ограничение применено':'Ограничение снято'}</strong> · <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
     <p className="st-moderation-reason"><bdi>{item.reason}</bdi></p>
    </li>)}</ol>
   </details>}
  </>}
  <div className="st-moderation-actions"><button type="button" className="secondary-button" disabled={pending||disabled} onClick={()=>void refresh()}>Обновить состояние ограничения</button></div>
 </section>;
}
export default function ModerationPanel(props:Props){
 if(props.role!=='administrator'||!props.caseId)return null;
 return <RestrictionPanel key={props.caseId} {...props}/>;
}
