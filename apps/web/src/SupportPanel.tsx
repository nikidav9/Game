import {useEffect,useRef,useState,type FormEvent} from 'react';
import ModerationPanel from './ModerationPanel';

type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type CaseStatus='open'|'waiting_user'|'resolved';
type CaseSummary={id:string;subject:string;status:CaseStatus;createdAt:string;updatedAt:string;ownerId?:string};
type CaseMessage={id:string;actor:'player'|'support';createdAt:string;body:string};
type CaseDetail=CaseSummary&{messages:CaseMessage[]};
type Notification={id:string;type:string;title:string;caseId?:string|null;createdAt:string;readAt?:string|null};
type Notifications={notifications:Notification[];unreadCount:number};
type Props={api:Api;signedIn:boolean;mode?:'player'|'staff';staffRole?:string;onSignIn?:()=>void};
const statusLabels:Record<CaseStatus,string>={open:'Открыто',waiting_user:'Ожидает ответа игрока',resolved:'Решено'};
const dateFormatter=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});
const time=(s:string)=>{const date=new Date(s);return Number.isNaN(date.getTime())?'Время неизвестно':dateFormatter.format(date);};
const errorText=(error:unknown)=>error instanceof Error&&error.message!=='Failed to fetch'?error.message:'Не удалось связаться с сервером.';
const newKey=()=>globalThis.crypto?.randomUUID?.()??'support-'+Date.now()+'-'+Math.random().toString(36).slice(2);
const safeId=(value:string)=>encodeURIComponent(value);
const subjectLimit=120,messageLimit=2000;
const wrapText={overflowWrap:'anywhere',whiteSpace:'pre-wrap'} as const;

export default function SupportPanel({api,signedIn,mode='player',staffRole,onSignIn}:Props){
  const staff=mode==='staff';
  const base=staff?'/support/inbox':'/support/cases';
  const [cases,setCases]=useState<CaseSummary[]>([]);
  const [detail,setDetail]=useState<CaseDetail|null>(null);
  const [nextCursor,setNextCursor]=useState<string|null>(null);
  const [filter,setFilter]=useState<'all'|CaseStatus>('all');
  const [loading,setLoading]=useState(false);
  const [detailLoading,setDetailLoading]=useState(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const [subject,setSubject]=useState('');
  const [message,setMessage]=useState('');
  const [reply,setReply]=useState('');
  const [status,setStatus]=useState<CaseStatus>('open');
  const [notifications,setNotifications]=useState<Notifications|null>(null);
  const [supportNotifications,setSupportNotifications]=useState<boolean|null>(null);
  const alive=useRef(false);
  const busy=useRef(false);
  const listLookup=useRef(0);
  const detailLookup=useRef(0);
  const receipt=useRef<{fingerprint:string;key:string}|null>(null);

  function saveCase(item:CaseDetail){
    setCases(list=>[item,...list.filter(old=>old.id!==item.id)].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)));
    setDetail(item);setStatus(item.status);
  }
  async function load(more=false){
    if(!signedIn)return;
    const generation=++listLookup.current;
    setLoading(true);setError('');setFeedback('');
    try{
      const query=new URLSearchParams();
      if(staff&&filter!=='all')query.set('status',filter);
      if(staff&&more&&nextCursor)query.set('cursor',nextCursor);
      const data=await api<{cases:CaseSummary[];nextCursor?:string|null}>(base+(query.size?'?'+query.toString():''));

      if(!alive.current||generation!==listLookup.current)return;
      setCases(before=>more?[...before,...data.cases.filter(incoming=>!before.some(previous=>previous.id===incoming.id))]:data.cases);
      setNextCursor(data.nextCursor??null);
      if(!staff){
        const [n,p]=await Promise.all([
          api<Notifications>('/notifications'),
          api<{support:boolean}>('/notifications/preferences'),
        ]);
        if(!alive.current||generation!==listLookup.current)return;
        setNotifications(n);setSupportNotifications(p.support===true);
      }
    }catch(error){if(alive.current&&generation===listLookup.current)setError(errorText(error));}
    finally{if(alive.current&&generation===listLookup.current)setLoading(false);}
  }
  useEffect(()=>{
    alive.current=true;
    void load();
    return()=>{alive.current=false;listLookup.current++;detailLookup.current++;};
  },[api,signedIn,base,filter]);

  async function open(id:string){
    if(busy.current)return;
    const generation=++detailLookup.current;
    setDetailLoading(true);setError('');setFeedback('');
    setDetail(null);setReply('');
    try{
      const result=await api<CaseDetail>(base+'/'+safeId(id));
      if(alive.current&&generation===detailLookup.current)saveCase(result);
    }catch(error){if(alive.current&&generation===detailLookup.current)setError(errorText(error));}
    finally{if(alive.current&&generation===detailLookup.current)setDetailLoading(false);}
  }
  async function mutation(action:()=>Promise<void>){
    if(busy.current||!signedIn||detailLoading)return;
    listLookup.current++;setLoading(false);
    busy.current=true;setPending(true);setError('');setFeedback('');
    try{await action();}
    catch(error){if(alive.current)setError(errorText(error));}
    finally{busy.current=false;if(alive.current)setPending(false);}
  }
  async function caseMutation(path:string,method:'POST'|'PATCH',body:Record<string,string>,success:string){
    const fingerprint=JSON.stringify([path,method,body]);
    const idempotencyKey=receipt.current?.fingerprint===fingerprint?receipt.current.key:newKey();
    receipt.current={fingerprint,key:idempotencyKey};
    const result=await api<CaseDetail>(path,method,{...body,idempotencyKey});
    if(alive.current){saveCase(result);setFeedback(success);receipt.current=null;}
  }
  function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(staff||!subject.trim()||!message.trim())return;
    void mutation(async()=>{
      await caseMutation(base,'POST',{subject:subject.trim(),message:message.trim()},'Обращение создано.');
      if(alive.current){setSubject('');setMessage('');}
    });
  }
  function sendReply(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!detail||!reply.trim())return;
    void mutation(async()=>{
      await caseMutation(base+'/'+safeId(detail.id)+'/replies','POST',{message:reply.trim()},'Ответ добавлен в обращение.');
      if(alive.current)setReply('');
    });
  }
  function changeStatus(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!staff||!detail||status===detail.status)return;
    void mutation(()=>caseMutation(base+'/'+safeId(detail.id)+'/status','PATCH',{status},'Статус обращения изменён.'));
  }
  function readNotification(id?:string){
    void mutation(async()=>{
      await api(id?'/notifications/'+safeId(id)+'/read':'/notifications/read-all','POST');
      const current=await api<Notifications>('/notifications');
      if(alive.current)setNotifications(current);
    });
  }
  function updatePreferences(support:boolean){
    void mutation(async()=>{
      const next=await api<{support:boolean}>('/notifications/preferences','PATCH',{support});
      if(alive.current){setSupportNotifications(next.support===true);setFeedback('Настройки уведомлений сохранены.');}
    });
  }

  if(!signedIn)return <section className="panel"><h2>Поддержка и уведомления</h2><p>Войди, чтобы создать обращение и видеть ответы в SkillTools.</p>{onSignIn&&<button className="gold-button" onClick={onSignIn}>Войти</button>}</section>;
  const listed=filter==='all'?cases:cases.filter(c=>c.status===filter);
  return <>
    <section className="panel" aria-label={staff?'Служебные обращения':'Мои обращения'}>
      <div className="panel-heading"><h2>{staff?'Входящие обращения':'Поддержка SkillTools'}</h2><button className="secondary-button" disabled={loading||detailLoading||pending} onClick={()=>void load()}>{loading?'Загружаем…':'Обновить список'}</button></div>
      <p>{staff?'Ответы остаются в обращении SkillTools и не отправляются по электронной почте.':'Обращение и ответы видны в личном кабинете SkillTools. Не прикладывай пароли, данные карты или другие секреты.'}</p>
      {error&&<p role="alert" className="notice">{error}</p>}{feedback&&<p role="status" className="feedback">{feedback}</p>}
      {!staff&&<details><summary>Новое обращение</summary><form onSubmit={create}>
        <label className="form-field">Тема<input name="support-subject" maxLength={subjectLimit} required value={subject} disabled={pending} onChange={e=>setSubject(e.target.value)}/></label>
        <label className="form-field">Сообщение<textarea name="support-message" rows={4} maxLength={messageLimit} required value={message} disabled={pending} onChange={e=>setMessage(e.target.value)}/></label>
        <button className="gold-button" type="submit" disabled={pending||!subject.trim()||!message.trim()}>Создать обращение</button>
      </form></details>}
      {staff&&<label className="form-field">Статус<select value={filter} onChange={e=>setFilter(e.target.value as 'all'|CaseStatus)}><option value="all">Все обращения</option>{Object.entries(statusLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}
      {!loading&&!listed.length?<p>Нет обращений.</p>:<ul className="chapter-list">{listed.map(item=><li className="chapter-row" key={item.id}>
        <span aria-hidden="true">▤</span><div style={{overflowWrap:'anywhere'}}><b>{item.subject}</b><small>{statusLabels[item.status]} · {time(item.updatedAt)}</small></div><button className="secondary-button" onClick={()=>void open(item.id)} disabled={pending||detailLoading}>Открыть</button>
      </li>)}</ul>}
      {staff&&nextCursor&&<button className="secondary-button" disabled={loading||detailLoading||pending} onClick={()=>void load(true)}>Показать ещё обращения</button>}
      {detailLoading&&<p aria-busy="true">Открываем обращение…</p>}
      {detail&&<article aria-label="История обращения">
        <h3 style={{overflowWrap:'anywhere'}}>{detail.subject}</h3><p><strong>{statusLabels[detail.status]}</strong></p>
        <ol className="chapter-list">{detail.messages.map(m=><li key={m.id} className="panel"><b>{m.actor==='support'?'Поддержка':staff?'Игрок':'Ты'}</b><small> · {time(m.createdAt)}</small><p style={wrapText}>{m.body}</p></li>)}</ol>
        <form onSubmit={sendReply}>
          <label className="form-field">Ответ<textarea name="support-reply" rows={3} maxLength={messageLimit} required value={reply} disabled={pending} onChange={e=>setReply(e.target.value)}/></label>
          {!staff&&detail.status==='resolved'&&<p>Новый ответ повторно откроет обращение.</p>}
          <button type="submit" className="gold-button" disabled={pending||!reply.trim()}>Добавить ответ</button>
        </form>
        {staff&&<form onSubmit={changeStatus}>
          <label className="form-field">Изменить статус<select value={status} disabled={pending} onChange={e=>setStatus(e.target.value as CaseStatus)}>{Object.entries(statusLabels).map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label>
          <button type="submit" className="secondary-button" disabled={pending||status===detail.status}>Сохранить статус</button>
        </form>}
        {staff&&staffRole==='administrator'&&<ModerationPanel key={detail.id} caseId={detail.id} api={api} role={staffRole} disabled={pending||detailLoading}/>}
      </article>}
    </section>
    {!staff&&<section className="panel" aria-label="Уведомления SkillTools">
      <div className="panel-heading"><h2>Уведомления</h2>{notifications?.unreadCount?<span className="week-badge">Непрочитанных: {notifications.unreadCount}</span>:null}</div>
      {supportNotifications!==null&&<label className="form-field"><span><input type="checkbox" checked={supportNotifications} disabled={pending} onChange={e=>updatePreferences(e.target.checked)}/> Новые ответы поддержки внутри SkillTools</span></label>}
      {!loading&&notifications?.notifications.length===0&&<p>Пока уведомлений нет.</p>}
      {!!notifications?.unreadCount&&<button className="secondary-button" disabled={pending} onClick={()=>readNotification()}>Отметить всё прочитанным</button>}
      <ol className="chapter-list">{notifications?.notifications.map(n=><li className="panel" key={n.id}>
        <strong style={{overflowWrap:'anywhere'}}>{n.title}</strong><p><small>{time(n.createdAt)} · {n.readAt?'Прочитано':'Новое'}</small></p>
        {n.caseId&&<button className="secondary-button" disabled={pending||detailLoading} onClick={()=>void open(n.caseId!)}>Открыть обращение</button>}{' '}
        {!n.readAt&&<button className="secondary-button" disabled={pending} onClick={()=>readNotification(n.id)}>Отметить прочитанным</button>}
      </li>)}</ol>
    </section>}
  </>;
}
