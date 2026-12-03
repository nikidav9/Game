import {randomUUID} from 'node:crypto';
import {Problem} from './problems.mjs';

export const restrictionHours=Object.freeze([1,24,72,168]);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const route=/^\/admin\/support\/cases\/([^/]+)\/game-restriction(?:\/(revoke))?$/;
const invalid=message=>new Problem(400,'INVALID_RESTRICTION',message);
const prohibited=()=>new Problem(403,'MODERATION_ADMIN_REQUIRED','Ограничения доступны только администратору.');
const noCase=()=>new Problem(404,'SUPPORT_CASE_NOT_FOUND','Обращение не найдено.');
const ineligible=()=>new Problem(403,'RESTRICTION_NOT_ELIGIBLE','Это действие доступно только для обычных игроков.');
const fields=`r.id,r.case_id AS "caseId",r.reason,r.created_at AS "createdAt",r.expires_at AS "expiresAt"`;

function reasonText(text) {
  if(typeof text!=='string')throw invalid('Укажи причину ограничения.');
  const cleaned=text.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/gu,' ').trim();
  if(Array.from(cleaned).length<8||Array.from(cleaned).length>500)
    throw invalid('Причина должна содержать от 8 до 500 символов.');
  return cleaned;
}

async function current(conn,userId) {
  const {rows:[row]}=await conn.query('SELECT '+fields+` FROM skilltools_game_restrictions r
    WHERE r.user_id=$1 AND r.revoked_at IS NULL AND r.expires_at>clock_timestamp()
    ORDER BY r.expires_at DESC,r.id LIMIT 1`,[userId]);
  return row??null;
}

async function visibleRestriction(conn,userId) {
  const {rows:[active]}=await conn.query(`SELECT r.expires_at AS "expiresAt" FROM skilltools_game_restrictions r
    JOIN skilltools_users u ON u.id=r.user_id WHERE r.user_id=$1 AND u.role='user'
      AND r.revoked_at IS NULL AND r.expires_at>clock_timestamp()
    ORDER BY r.expires_at DESC,r.id LIMIT 1`,[userId]);
  return active??null;
}

export async function assertGameAllowed(conn,userId) {
  const active=await visibleRestriction(conn,userId);
  if(active)throw new Problem(403,'GAME_RESTRICTED','Игровые действия временно ограничены. Игровые миры и обращения можно открыть.',{expiresAt:active.expiresAt});
}

export function gameMutation(method,path) {
  return ['POST','PATCH','DELETE'].includes(method)&&
    (/^\/(?:worlds|learning)(?:\/|$)/.test(path)||/^\/me\/entitlements(?:\/|$)/.test(path));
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

async function review(conn,targetId,eligible) {
  const restriction=await current(conn,targetId);
  const {rows:history}=await conn.query(`SELECT a.id,a.action,a.reason,a.case_id AS "caseId",
    a.actor_id AS "actorId",a.created_at AS "createdAt" FROM skilltools_moderation_audit a
    JOIN skilltools_game_restrictions r ON r.id=a.restriction_id WHERE r.user_id=$1
    ORDER BY a.created_at DESC,a.id DESC LIMIT 25`,[targetId]);
  return {eligible,allowedHours:restrictionHours,restriction,history};
}

export function createModeration(pool) {
  return {
    applies:gameMutation,
    matches:path=>route.test(path),
    assertAllowed:userId=>assertGameAllowed(pool,userId),
    own:async userId=>({restriction:await visibleRestriction(pool,userId)}),
    async handle({user,method,path,body={}}) {
      const [,caseId,action]=path.match(route)??[];
      if(!uuid.test(caseId??'')||(method==='GET'&&action)||!['GET','POST'].includes(method))return undefined;
      return transaction(pool,async conn=>{
        const {rows:[actor]}=await conn.query('SELECT role FROM skilltools_users WHERE id=$1 FOR SHARE',[user.id]);
        if(actor?.role!=='administrator')throw prohibited();
        const {rows:[item]}=await conn.query('SELECT owner_id FROM skilltools_support_cases WHERE id=$1',[caseId]);
        if(!item)throw noCase();
        if(method==='GET') {
          const {rows:[owner]}=await conn.query('SELECT role FROM skilltools_users WHERE id=$1',[item.owner_id]);
          if(!owner)throw noCase();
          return {status:200,data:await review(conn,item.owner_id,item.owner_id!==user.id&&owner.role==='user')};
        }
        // Never take an upgrade lock on self. Recheck the target role under
        // lock before allowing an action, even if an earlier GET looked eligible.
        if(item.owner_id===user.id)throw ineligible();
        const {rows:[preflight]}=await conn.query('SELECT role FROM skilltools_users WHERE id=$1',[item.owner_id]);
        if(!preflight)throw noCase();
        if(preflight.role!=='user')throw ineligible();
        const {rows:[target]}=await conn.query('SELECT role FROM skilltools_users WHERE id=$1 FOR UPDATE',[item.owner_id]);
        if(!target)throw noCase();
        if(target.role!=='user')throw ineligible();
        const allowed=action?['reason','expectedRestrictionId']:['reason','durationHours'];
        if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!allowed.includes(key)))
          throw invalid('Проверь данные запроса.');
        const reason=reasonText(body.reason);
        const active=await current(conn,item.owner_id);
        let id,kind;
        if(action==='revoke') {
          if(typeof body.expectedRestrictionId!=='string'||!uuid.test(body.expectedRestrictionId))
            throw invalid('Обнови данные об ограничении.');
          if(!active)throw new Problem(409,'RESTRICTION_NOT_ACTIVE','Активного ограничения нет.');
          if(active.id!==body.expectedRestrictionId)
            throw new Problem(409,'RESTRICTION_VERSION_CONFLICT','Ограничение изменилось. Обнови данные и проверь действие.');
          id=active.id;
          kind='revoke';
          await conn.query('UPDATE skilltools_game_restrictions SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE id=$1',[id,user.id]);
        } else {
          if(!restrictionHours.includes(body.durationHours))throw invalid('Выбери один из предложенных сроков.');
          if(active)throw new Problem(409,'RESTRICTION_ACTIVE','Ограничение уже действует.');
          id=randomUUID();
          kind='apply';
          await conn.query(`WITH stamp AS (SELECT clock_timestamp() AS ts)
            INSERT INTO skilltools_game_restrictions(id,user_id,case_id,applied_by,reason,created_at,expires_at)
            SELECT $1,$2,$3,$4,$5,ts,ts+make_interval(hours=>$6) FROM stamp`,[id,item.owner_id,caseId,user.id,reason,body.durationHours]);
        }
        await conn.query(`INSERT INTO skilltools_moderation_audit(id,restriction_id,case_id,actor_id,action,reason)
          VALUES($1,$2,$3,$4,$5,$6)`,[randomUUID(),id,caseId,user.id,kind,reason]);
        return {status:200,data:await review(conn,item.owner_id,true)};
      });
    }
  };
}
