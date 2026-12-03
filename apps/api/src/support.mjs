import {createHash,randomUUID} from 'node:crypto';
import {Problem} from './problems.mjs';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const statuses=new Set(['open','waiting_user','resolved']);
const staffRoles=new Set(['support','administrator']);
const invalid=message=>new Problem(400,'INVALID_SUPPORT_INPUT',message);
const noCase=()=>new Problem(404,'SUPPORT_CASE_NOT_FOUND','Обращение не найдено.');
const forbidden=()=>new Problem(403,'SUPPORT_STAFF_REQUIRED','Этот раздел доступен сотрудникам поддержки.');
const unauthorized=()=>new Problem(401,'AUTH_REQUIRED','Войди, чтобы продолжить.');
const conflict=()=>new Problem(409,'KEY_REUSED','Ключ запроса уже использован для другого действия.');
const ok=(data,status=200)=>({status,data});
const caseFields=`id,owner_id AS "ownerId",subject,status,created_at AS "createdAt",updated_at AS "updatedAt"`;
const noticeFields=`id,case_id AS "caseId",type,created_at AS "createdAt",read_at AS "readAt"`;

function input(body,fields) {
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!fields.includes(key)))
    throw invalid('Проверь данные запроса.');
  return body;
}

function plain(value,max,multiline) {
  if(typeof value!=='string')throw invalid('Введи текст.');
  let normalized=value.normalize('NFC').replace(/\r\n?/g,'\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'');
  normalized=multiline?normalized.replace(/\t/g,' ').trim():normalized.replace(/\s+/gu,' ').trim();
  if(!normalized||Array.from(normalized).length>max||Buffer.byteLength(normalized,'utf8')>max*4)
    throw invalid('Текст должен содержать от 1 до '+max+' символов.');
  return normalized;
}

async function transaction(pool,work) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const result=await work(client);
    await client.query('COMMIT');
    return result;
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {client.release();}
}

async function staffRole(conn,actorId) {
  const {rows:[account]}=await conn.query('SELECT role FROM skilltools_users WHERE id=$1 FOR SHARE',[actorId]);
  if(!staffRoles.has(account?.role))throw forbidden();
  return account.role;
}
function viewCase(row,staff) {
  const {ownerId,cursorTime,...rest}=row;
  return staff?{...rest,ownerId}:rest;
}
async function subjectCase(conn,id,userId,staff) {
  const filter=staff?'':' AND owner_id=$2';
  const {rows:[row]}=await conn.query('SELECT '+caseFields+' FROM skilltools_support_cases WHERE id=$1'+filter,staff?[id]:[id,userId]);
  if(!row)throw noCase();
  return row;
}
async function detail(conn,row,staff) {
  const {rows}=await conn.query(`SELECT id,actor_id AS "actorId",actor_role AS "actorRole",body,
    created_at AS "createdAt" FROM skilltools_support_messages WHERE case_id=$1 ORDER BY ordinal`,[row.id]);
  return {...viewCase(row,staff),messages:rows.map(({actorId,actorRole,...message})=>({
    ...message,actor:actorRole==='player'?'player':'support',...(staff?{actorId,actorRole}:{})
  }))};
}

async function lockCase(conn,id,userId,staff) {
  const scoped=await subjectCase(conn,id,userId,staff);
  const owner=await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR KEY SHARE',[scoped.ownerId]);
  if(!owner.rowCount)throw noCase();
  const {rows:[row]}=await conn.query('SELECT '+caseFields+' FROM skilltools_support_cases WHERE id=$1 FOR UPDATE',[id]);
  if(!row)throw noCase();
  return row;
}

async function idem(conn,userId,key,name,data) {
  if(key===undefined)return {};
  if(typeof key!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(key))
    throw invalid('Некорректный ключ запроса.');
  const hash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
  await conn.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[userId,key]);
  const {rows:[previous]}=await conn.query(`SELECT case_id,operation,input_hash FROM skilltools_support_commands
    WHERE actor_id=$1 AND idempotency_key=$2`,[userId,key]);
  if(previous&&(previous.operation!==name||previous.input_hash!==hash))throw conflict();
  return {id:previous?.case_id,write:async caseId=>{
    await conn.query(`INSERT INTO skilltools_support_commands(actor_id,idempotency_key,operation,input_hash,case_id)
      VALUES($1,$2,$3,$4,$5)`,[userId,key,name,hash,caseId]);
  }};
}

async function notify(conn,ownerId,caseId,type) {
  const {rows:[pref]}=await conn.query('SELECT support FROM skilltools_notification_preferences WHERE user_id=$1',[ownerId]);
  if(pref?.support===false)return;
  // One latest notification per case avoids duplicate alerts during bursts.
  // Assign a new id on replacement so a delayed read of the old alert cannot
  // accidentally clear a newer one.
  await conn.query(`INSERT INTO skilltools_notifications(id,user_id,case_id,type) VALUES($1,$2,$3,$4)
    ON CONFLICT(user_id,case_id) DO UPDATE SET id=excluded.id,type=excluded.type,
      created_at=excluded.created_at,read_at=NULL`,[randomUUID(),ownerId,caseId,type]);
}

function notice(row) {
  return {...row,title:row.type==='support-replied'?'Поддержка ответила на обращение':'Статус обращения изменён'};
}
function readCursor(value) {
  if(!value)return [];
  if(!/^[A-Za-z0-9_-]{1,200}$/.test(value))throw invalid('Некорректная страница обращений.');
  let data;
  try{data=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));}catch{}
  if(!Array.isArray(data)||data.length!==2||typeof data[0]!=='string'
    ||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?[+-]\d{2}(?::\d{2})?$/.test(data[0])||!uuid.test(data[1]))
    throw invalid('Некорректная страница обращений.');
  return data;
}

export function createSupport(pool) {
  return {
    async exported(ownerId) {
      const result=await pool.query('SELECT '+caseFields+' FROM skilltools_support_cases WHERE owner_id=$1 ORDER BY created_at,id',[ownerId]);
      const cases=await Promise.all(result.rows.map(row=>detail(pool,row,false)));
      const {rows}=await pool.query('SELECT '+noticeFields+' FROM skilltools_notifications WHERE user_id=$1 ORDER BY created_at DESC,id',[ownerId]);
      const {rows:[pref]}=await pool.query('SELECT support FROM skilltools_notification_preferences WHERE user_id=$1',[ownerId]);
      return {supportCases:cases,notifications:rows.map(notice),notificationPreferences:{support:pref?.support??true}};
    },
    async handle({user,method,path,body={},query=new URLSearchParams()}) {
      const userId=user.id;
      if(path==='/notifications'&&method==='GET') {
        const {rows}=await pool.query('SELECT '+noticeFields+' FROM skilltools_notifications WHERE user_id=$1 ORDER BY created_at DESC,id',[userId]);
        return ok({notifications:rows.map(notice),unreadCount:rows.filter(r=>!r.readAt).length});
      }
      if(path==='/notifications/preferences') {
        if(method==='GET') {
          const {rows:[row]}=await pool.query('SELECT support FROM skilltools_notification_preferences WHERE user_id=$1',[userId]);
          return ok({support:row?.support??true});
        }
        if(method==='PATCH') {
          const {support}=input(body,['support']);
          if(typeof support!=='boolean')throw invalid('Укажи, нужны ли уведомления поддержки.');
          await pool.query(`INSERT INTO skilltools_notification_preferences(user_id,support) VALUES($1,$2)
            ON CONFLICT(user_id) DO UPDATE SET support=excluded.support,updated_at=clock_timestamp()`,[userId,support]);
          return ok({support});
        }
      }
      if(path==='/notifications/read-all'&&method==='POST') {
        await pool.query('UPDATE skilltools_notifications SET read_at=clock_timestamp() WHERE user_id=$1 AND read_at IS NULL',[userId]);
        return ok(undefined,204);
      }
      const [,notificationId]=path.match(/^\/notifications\/([^/]+)\/read$/)??[];
      if(uuid.test(notificationId??'')&&method==='POST') {
        const {rowCount}=await pool.query(`UPDATE skilltools_notifications SET read_at=COALESCE(read_at,clock_timestamp())
          WHERE id=$1 AND user_id=$2`,[notificationId,userId]);
        if(!rowCount)throw new Problem(404,'NOTIFICATION_NOT_FOUND','Уведомление не найдено.');
        return ok(undefined,204);
      }

      if(path==='/support/cases'&&method==='GET') {
        const {rows}=await pool.query('SELECT '+caseFields+' FROM skilltools_support_cases WHERE owner_id=$1 ORDER BY updated_at DESC,id DESC',[userId]);
        return ok({cases:rows.map(row=>viewCase(row,false))});
      }
      if(path==='/support/cases'&&method==='POST') {
        const args=input(body,['subject','message','idempotencyKey']);
        const subject=plain(args.subject,120,false),message=plain(args.message,2000,true);
        return transaction(pool,async conn=>{
          const actor=await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR UPDATE',[userId]);
          if(!actor.rowCount)throw unauthorized();
          const replay=await idem(conn,userId,args.idempotencyKey,'create',{subject,message});
          if(replay.id)return ok(await detail(conn,await subjectCase(conn,replay.id,userId,false),false),201);
          const {rowCount}=await conn.query('SELECT 1 FROM skilltools_support_cases WHERE owner_id=$1 LIMIT 30',[userId]);
          if(rowCount>=30)throw new Problem(409,'SUPPORT_CASE_LIMIT','Достигнут предел обращений.');
          const {rows:[row]}=await conn.query('INSERT INTO skilltools_support_cases(id,owner_id,subject) VALUES($1,$2,$3) RETURNING '+caseFields,
            [randomUUID(),userId,subject]);
          await conn.query(`INSERT INTO skilltools_support_messages(id,case_id,actor_id,actor_role,body,ordinal)
            VALUES($1,$2,$3,'player',$4,1)`,[randomUUID(),row.id,userId,message]);
          await replay.write?.(row.id);
          return ok(await detail(conn,row,false),201);
        });
      }
      if(path==='/support/inbox'&&method==='GET') {
        return transaction(pool,async conn=>{
          await staffRole(conn,userId);
          const status=query.get('status');
          if(status&&!statuses.has(status))throw invalid('Некорректный статус обращения.');
          const [date,id]=readCursor(query.get('cursor'));
          const {rows}=await conn.query(`SELECT ${caseFields},updated_at::text AS "cursorTime"
            FROM skilltools_support_cases WHERE ($1::text IS NULL OR status=$1)
            AND ($2::timestamptz IS NULL OR (updated_at,id)<($2::timestamptz,$3::uuid))
            ORDER BY updated_at DESC,id DESC LIMIT 51`,[status||null,date??null,id??null]);
          const last=rows[49];
          const nextCursor=rows.length>50?Buffer.from(JSON.stringify([last.cursorTime,last.id])).toString('base64url'):null;
          return ok({cases:rows.slice(0,50).map(row=>viewCase(row,true)),nextCursor});
        });
      }
      const [,scope,caseId,action]=path.match(/^\/support\/(cases|inbox)\/([^/]+)(?:\/(replies|status))?$/)??[];
      if(!uuid.test(caseId??''))return undefined;
      const staff=scope==='inbox';

      if(method==='GET'&&!action) {
        return transaction(pool,async conn=>{
          if(staff)await staffRole(conn,userId);
          return ok(await detail(conn,await subjectCase(conn,caseId,userId,staff),staff));
        });
      }
      if(method==='POST'&&action==='replies'||method==='PATCH'&&staff&&action==='status') {
        const reply=method==='POST';
        const args=input(body,reply?['message','idempotencyKey']:['status','idempotencyKey']);
        const value=reply?plain(args.message,2000,true):args.status;
        if(!reply&&!statuses.has(value))throw invalid('Некорректный статус обращения.');
        return transaction(pool,async conn=>{
          const actorRole=staff?await staffRole(conn,userId):'player';
          const row=await lockCase(conn,caseId,userId,staff);
          const replay=await idem(conn,userId,args.idempotencyKey,scope+':'+action,{caseId,value});
          if(replay.id)return ok(await detail(conn,row,staff));
          let next;
          if(reply) {
            const {rows:[{count}]}=await conn.query('SELECT MAX(ordinal)::int AS count FROM skilltools_support_messages WHERE case_id=$1',[caseId]);
            if((count??0)>=50)throw new Problem(409,'SUPPORT_MESSAGE_LIMIT','В этом обращении больше нельзя отправить сообщений.');
            await conn.query(`INSERT INTO skilltools_support_messages(id,case_id,actor_id,actor_role,body,ordinal)
              VALUES($1,$2,$3,$4,$5,$6)`,[randomUUID(),caseId,userId,actorRole,value,(count??0)+1]);
            next=staff?'waiting_user':'open';
          } else next=value;
          let updated=row;
          if(reply||row.status!==next) {
            ({rows:[updated]}=await conn.query('UPDATE skilltools_support_cases SET status=$2,updated_at=clock_timestamp() WHERE id=$1 RETURNING '+caseFields,[caseId,next]));
            if(staff&&row.ownerId!==userId)await notify(conn,row.ownerId,caseId,reply?'support-replied':'support-status');
          }
          await replay.write?.(row.id);
          return ok(await detail(conn,updated,staff));
        });
      }
      return undefined;
    }
  };
}
