import {randomUUID} from 'node:crypto';
import {Problem} from './problems.mjs';
import {isAuthoredText,validatePublishedRequirements} from '../../../packages/published-worlds/index.mjs';

const contentRoles=['content_editor','reviewer','administrator'];
const draftRoles=['content_editor','administrator'];
const reviewRoles=['reviewer','administrator'];
const analyticsRoles=['support','administrator'];
const validId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const slugShape=/^[a-z0-9][a-z0-9-]{1,63}$/;
const own = (value,key) => Object.hasOwn(value,key);
const object=(value)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const bounded=(value,max)=>isAuthoredText(value,max)&&value.trim().length>0;
const key=(value)=>typeof value==='string'&&validId.test(value);
const list=(value)=>Array.isArray(value)&&value.length<=200;
const itemList=(value)=>list(value)&&value.every(key)&&new Set(value).size===value.length;
const simple=(value, props)=>object(value)&&Object.keys(value).every(k=>props.includes(k));
const scenarioEffectLimit=Object.freeze({budget:50000,trust:100,reputation:100});
const validEffects=(value)=>simple(value,Object.keys(scenarioEffectLimit))&&Object.entries(value).every(([name,delta])=>
  Number.isSafeInteger(delta)&&Math.abs(delta)<=scenarioEffectLimit[name]);

const forbidden=()=>new Problem(403,'ADMIN_FORBIDDEN','Недостаточно прав для этого действия.');
const invalid=(message,details={})=>new Problem(400,'INVALID_ADMIN_INPUT',message,details);
const missing=()=>new Problem(404,'CONTENT_NOT_FOUND','Редакция не найдена.');
const stale=()=>new Problem(409,'CONTENT_VERSION_CONFLICT','Редакция уже изменена. Обнови данные.');
const transition=(message)=>new Problem(409,'INVALID_CONTENT_TRANSITION',message);

export function validateContentGraph(graph) {
  const issues=[];
  if (!simple(graph,['entry','nodes','skills','npcs','items']) || !key(graph.entry) || !list(graph.nodes) ||
      !graph.nodes.length || !list(graph.skills)) return ['Нужны entry, непустой массив nodes и массив skills.'];
  const nodes=new Map();
  const skills=new Map();
  const npcs=new Set();
  const items=new Map();
  if (own(graph,'npcs')) {
    if (!list(graph.npcs)) issues.push('Список персонажей должен содержать не больше 200 записей.');
    else for (const [i,npc] of graph.npcs.entries()) {
      if (!simple(npc,['id','name','role']) || !key(npc.id) || !bounded(npc.name,160) ||
          own(npc,'role')&&!bounded(npc.role,160)) {
        issues.push('Некорректный персонаж №'+(i+1)+'. Имя и роль: до 160 символов.');
      } else if (npcs.has(npc.id)) issues.push('Повторяется персонаж: '+npc.id+'.');
      else npcs.add(npc.id);
    }
  }
  if (own(graph,'items')) {
    if (!list(graph.items)) issues.push('Список предметов должен содержать не больше 200 записей.');
    else for (const [i,item] of graph.items.entries()) {
      if (!simple(item,['id','title','initial']) || !key(item.id) || !bounded(item.title,160) ||
          !Number.isSafeInteger(item.initial) || item.initial<0 || item.initial>10_000) {
        issues.push('Некорректный предмет №'+(i+1)+'. Начальное количество: целое число от 0 до 10000.');
      } else if (items.has(item.id)) issues.push('Повторяется предмет: '+item.id+'.');
      else items.set(item.id,item);
    }
  }
  for (const [i,node] of graph.nodes.entries()) {
    if (!simple(node,['id','title','body','terminal','next','skills','effects','npcId','brief','chapterLabel','itemEffects','requirements']) || !key(node.id) || !bounded(node.title,160) ||
        own(node,'body')&&!isAuthoredText(node.body,5000) ||
        own(node,'terminal')&&typeof node.terminal!=='boolean' ||
        own(node,'next')&&!itemList(node.next) || own(node,'skills')&&!itemList(node.skills)) {
      issues.push('Некорректный сюжетный узел №'+(i+1)+'.');
    } else if (nodes.has(node.id)) issues.push('Повторяется узел: '+node.id+'.');
    else nodes.set(node.id,node);
    if (own(node??{},'effects')&&!validEffects(node.effects)) {
      issues.push('Эффекты сюжетного узла №'+(i+1)+' должны содержать только целые изменения budget (до ±50000), trust и reputation (до ±100).');
    }
    if (own(node??{},'npcId')&&(!key(node.npcId)||!npcs.has(node.npcId))) {
      issues.push('Узел №'+(i+1)+' ссылается на неизвестного персонажа.');
    }
    if (own(node??{},'brief')&&!isAuthoredText(node.brief,1200)) {
      issues.push('Бриф узла №'+(i+1)+' должен быть текстом не длиннее 1200 символов.');
    }
    if (own(node??{},'chapterLabel')&&!bounded(node.chapterLabel,120)) {
      issues.push('Название главы для узла №'+(i+1)+' должно содержать от 1 до 120 символов.');
    }
    if (own(node??{},'itemEffects')) {
      if (!object(node.itemEffects)||Object.keys(node.itemEffects).length>200) {
        issues.push('Изменения предметов узла №'+(i+1)+' должны быть объектом с идентификаторами предметов.');
      } else for (const [itemId,delta] of Object.entries(node.itemEffects)) {
        if (!key(itemId)||!items.has(itemId)) issues.push('Узел №'+(i+1)+' ссылается на неизвестный предмет.');
        if (!Number.isSafeInteger(delta)||Math.abs(delta)>1000)
          issues.push('Изменение количества предмета в узле №'+(i+1)+' должно быть целым числом от −1000 до 1000.');
      }
    }
  }
  for (const [i,skill] of graph.skills.entries()) {
    if (!simple(skill,['id','title','requires']) || !key(skill.id) || !bounded(skill.title,160) ||
       own(skill,'requires')&&!itemList(skill.requires)) issues.push('Некорректный навык №'+(i+1)+'.');
    else if (skills.has(skill.id)) issues.push('Повторяется навык: '+skill.id+'.');
    else skills.set(skill.id,skill);
  }
  if (!nodes.has(graph.entry)) issues.push('Входной узел не существует.');
  const reverse=new Map([...nodes.keys()].map(id=>[id,[]]));
  const terminal=[];
  for (const node of nodes.values()) {
    const next=node.next??[];
    if (node.terminal) {
      terminal.push(node.id);
      if (next.length) issues.push('Финальный узел не должен иметь переходы: '+node.id+'.');
    }
    for (const nextId of next) {
      if (!nodes.has(nextId)) issues.push('Перейти из '+node.id+' в неизвестный узел '+nextId+' нельзя.');
      else reverse.get(nextId).push(node.id);
    }
    for (const skill of node.skills??[]) if (!skills.has(skill)) issues.push('Узел '+node.id+' ссылается на неизвестный навык '+skill+'.');
  }
  const visit=(roots,edges)=>{
    const seen=new Set(), queue=[...roots];
    while (queue.length) {
      const id=queue.pop();
      if (seen.has(id)||!nodes.has(id)) continue;
      seen.add(id);
      for (const next of edges(id)??[]) queue.push(next);
    }
    return seen;
  };
  if (!terminal.length) issues.push('Добавь хотя бы один финальный узел.');
  const reachable=visit([graph.entry],id=>nodes.get(id)?.next);
  const terminate=visit(terminal,id=>reverse.get(id));
  for (const id of nodes.keys()) {
    if (!reachable.has(id)) issues.push('Недостижимый узел: '+id+'.');
    else if (!terminate.has(id)) issues.push('Из узла '+id+' нельзя дойти до финала.');
  }
  const visiting=new Set(), visited=new Set();
  const visitSkill=(id)=>{
    if (visiting.has(id)) { issues.push('Циклическая зависимость навыков у '+id+'.'); return; }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const required of skills.get(id)?.requires??[]) {
      if (!skills.has(required)) issues.push('Навык '+id+' требует неизвестный навык '+required+'.');
      else visitSkill(required);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of skills.keys()) visitSkill(id);
  issues.push(...validatePublishedRequirements({entry:graph.entry,nodes:[...nodes.values()],items:[...items.values()]}));
  return issues.slice(0,20);
}

const fields=`id,slug,revision,title,status,version,authored_by AS "authoredBy",reviewed_by AS "reviewedBy",
 created_at AS "createdAt",updated_at AS "updatedAt",published_at AS "publishedAt"`;
const full=fields+',graph';
const ok=(data,status=200)=>({status,data});
const transitions={
  submit:{from:'draft',to:'submitted',roles:draftRoles},
  approve:{from:'submitted',to:'approved',roles:reviewRoles},
  reject:{from:'submitted',to:'draft',roles:reviewRoles},
  publish:{from:'approved',to:'published',roles:['administrator']},
  archive:{from:'published',to:'archived',roles:['administrator']},
};
const graphBytes=(graph)=>Buffer.byteLength(JSON.stringify(graph)??'','utf8');
function checkedGraph(graph) {
  if (graphBytes(graph)>14_000) throw invalid('Граф должен занимать не больше 14 КБ.');
  const issues=validateContentGraph(graph);
  if (issues.length) throw invalid('Исправь ошибки в графе.',{issues});
  return JSON.stringify(graph);
}
function input(body,fields) {
  if (!simple(body,fields)||!fields.every(f=>own(body,f))) throw invalid('Проверь поля редакции.');
  return body;
}
function version(number) {
  if (!Number.isSafeInteger(number)||number<0||number>=2147483647) throw invalid('Нужна корректная версия редакции.');
  return number;
}
function title(value) {
  if (!bounded(value,160)) throw invalid('Название должно содержать от 1 до 160 символов.');
  return value.trim();
}
function allow(role,roles) { if (!roles.includes(role)) throw forbidden(); }
async function getRole(client,user,lock=false) {
  if (!user?.id) throw new Problem(401,'UNAUTHENTICATED','Войди в аккаунт.');
  const {rows:[result]}=await client.query('SELECT role FROM skilltools_users WHERE id=$1'+(lock?' FOR SHARE':''),[user.id]);
  if (!result) throw new Problem(401,'UNAUTHENTICATED','Войди в аккаунт.');
  return result.role;
}
async function mutate(pool,user,roles,execute) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const role=await getRole(client,user,true);
    allow(role,roles);
    const res=await execute(client,role);
    await client.query('COMMIT');
    return res;
  } catch(e) {
    await client.query('ROLLBACK');
    if(e.code==='23505'&&e.constraint==='skilltools_content_published_slug') {
      throw transition('Для этого мира уже есть публикация. Сначала архивируй старую редакцию.');
    }
    throw e;
  } finally { client.release(); }
}
async function locked(client,id,v) {
  const {rows:[row]}=await client.query('SELECT '+full+' FROM skilltools_content_revisions WHERE id=$1 FOR UPDATE',[id]);
  if (!row) throw missing();
  if (row.version!==v) throw stale();
  return row;
}
const audit=(client,user,id,atVersion,action)=>client.query(
  'INSERT INTO skilltools_admin_audit(actor_user_id,revision_id,version,action) VALUES($1,$2,$3,$4)',
  [user.id,id,atVersion,action]);

export function createAdmin(pool) {
  return {
    async handle({user,method,path,body}){
      if (!path.startsWith('/admin/')) return undefined;
      if (method==='GET'&&path==='/admin/me') {
        const role=await getRole(pool,user);
        allow(role,[...contentRoles,'support']);
        return ok({role});
      }
      if (method==='GET'&&path==='/admin/analytics') {
        allow(await getRole(pool,user),analyticsRoles);
        const {rows:[counts]}=await pool.query(`
          SELECT
            (SELECT count(*)::int FROM skilltools_users WHERE created_at>=now()-interval '30 days') AS "registrations",
            (SELECT count(*)::int FROM skilltools_worlds WHERE created_at>=now()-interval '30 days') AS "worldStarts",
            (SELECT count(*)::int FROM skilltools_worlds WHERE updated_at>=now()-interval '30 days' AND state->>'status' IN ('complete','completed','won')) AS "worldCompletions",
            (SELECT count(*)::int FROM skilltools_users) AS "registeredUsers",
            (SELECT count(*)::int FROM skilltools_worlds) AS "startedWorlds",
            (SELECT count(*)::int FROM skilltools_worlds WHERE state->>'status' IN ('complete','completed','won')) AS "completedWorlds"
        `);
        const {rows:[activity]}=await pool.query(`
          SELECT count(DISTINCT user_id) FILTER (WHERE active_on=(now() AT TIME ZONE 'UTC')::date)::int AS dau,
                 count(DISTINCT user_id) FILTER (WHERE active_on>=(now() AT TIME ZONE 'UTC')::date-6)::int AS wau,
                 count(DISTINCT user_id)::int AS mau
          FROM skilltools_activity_days WHERE active_on>=(now() AT TIME ZONE 'UTC')::date-29
        `);
        const {rows:retention}=await pool.query(`
          WITH days(n) AS (VALUES(1),(7),(30)), today(d) AS (SELECT (now() AT TIME ZONE 'UTC')::date)
          SELECT n AS day, count(u.id)::int AS mature,
            count(a.user_id)::int AS returned
          FROM days CROSS JOIN today
          LEFT JOIN skilltools_users u ON (u.created_at AT TIME ZONE 'UTC')::date BETWEEN d-90 AND d-n
          LEFT JOIN skilltools_activity_days a ON a.user_id=u.id AND a.active_on=(u.created_at AT TIME ZONE 'UTC')::date+n
          GROUP BY n ORDER BY n
        `);
        const {rows:byTrack}=await pool.query(`
          SELECT COALESCE(state->>'trackId','marketing') AS track,
            count(*)::int AS started,
            count(*) FILTER (WHERE COALESCE(state->>'period',state->>'week','0') ~ '^[1-9][0-9]*$')::int AS "firstTurn",
            count(*) FILTER (WHERE state->>'status' IN ('complete','completed','won'))::int AS completed
          FROM skilltools_worlds WHERE created_at>=now()-interval '30 days'
          GROUP BY 1 ORDER BY started DESC,track LIMIT 30
        `);
        const {rows:byChapter}=await pool.query(`
          SELECT COALESCE(state->>'trackId','marketing') AS track,COALESCE(state->>'chapter','1') AS chapter,count(*)::int AS active
          FROM skilltools_worlds WHERE state->>'status'='active' AND updated_at>=now()-interval '30 days'
          GROUP BY 1,2 ORDER BY track,chapter LIMIT 120
        `);
        const {rows:[education]}=await pool.query(`
          SELECT
            (SELECT count(*)::int FROM skilltools_learning_attempts WHERE created_at>=now()-interval '30 days') AS "practiceAttempts",
            (SELECT count(*)::int FROM skilltools_learning_attempts WHERE created_at>=now()-interval '30 days' AND result->'grade'->>'passed'='true') AS "passedPractice",
            (SELECT count(*)::int FROM skilltools_entitlements WHERE resource='pro-preview' AND (expires_at IS NULL OR expires_at>now())) AS "activeFreePro",
            (SELECT COALESCE(sum(total_reveals),0)::int FROM skilltools_learning_hints) AS "learningHints",
            (SELECT count(*)::int FROM skilltools_learning_diagnostics WHERE updated_at>=now()-interval '30 days') AS "recentDiagnostics"
        `);
        return ok({days:30,...counts,...activity,...education,byTrack,byChapter,
          retention:retention.map(x=>({...x,rate:x.mature?x.returned/x.mature:null}))});
      }
      if (method==='GET'&&path==='/admin/audit') {
        allow(await getRole(pool,user),['administrator']);
        const {rows:items}=await pool.query(`SELECT id,action,actor_user_id AS "actorId",revision_id AS "revisionId",version,
          occurred_at AS "occurredAt" FROM skilltools_admin_audit ORDER BY id DESC LIMIT 100`);
        return ok({items});
      }
      if (method==='POST'&&path==='/admin/content/validate') {
        allow(await getRole(pool,user),contentRoles);
        const {graph}=input(body,['graph']);
        const issues=graphBytes(graph)>14_000 ? ['Граф должен занимать не больше 14 КБ.'] : validateContentGraph(graph);
        return ok({valid:!issues.length,issues});
      }
      if (path==='/admin/content') {
        if (method==='GET') {
          allow(await getRole(pool,user),contentRoles);
          const {rows:items}=await pool.query('SELECT '+fields+' FROM skilltools_content_revisions ORDER BY updated_at DESC,id LIMIT 100');
          return ok({items});
        }
        if (method==='POST') return mutate(pool,user,draftRoles,async(client)=>{
          const {slug,title:rawTitle,graph}=input(body,['slug','title','graph']);
          if (typeof slug!=='string'||!slugShape.test(slug)) throw invalid('У slug должны быть только a–z, цифры и дефисы (2–64 знака).');
          const graphText=checkedGraph(graph);
          const name=title(rawTitle);
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',[slug]);
          const {rows:[item]}=await client.query(`INSERT INTO skilltools_content_revisions(id,slug,revision,title,graph,authored_by)
            SELECT $1,$2,coalesce(max(revision),0)+1,$3,$4,$5 FROM skilltools_content_revisions WHERE slug=$2 RETURNING `+full,
            [randomUUID(),slug,name,graphText,user.id]);
          await audit(client,user,item.id,item.version,'create');
          return ok(item,201);
        });
      }
      const [,rawId,action]=path.match(/^\/admin\/content\/([^/]+)(?:\/([a-z]+))?$/)??[];
      if (!uuid.test(rawId??'')) return undefined;
      if (!action&&method==='GET') {
        allow(await getRole(pool,user),contentRoles);
        const {rows:[item]}=await pool.query('SELECT '+full+' FROM skilltools_content_revisions WHERE id=$1',[rawId]);
        if (!item) throw missing();
        return ok(item);
      }
      if (!action&&method==='PATCH') return mutate(pool,user,draftRoles,async(client,role)=>{
        const {title:rawTitle,graph,expectedVersion}=input(body,['title','graph','expectedVersion']);
        const item=await locked(client,rawId,version(expectedVersion));
        if(item.status!=='draft') throw transition('Изменять можно только черновик.');
        if(role!=='administrator'&&item.authoredBy!==user.id) throw forbidden();
        const {rows:[updated]}=await client.query(`UPDATE skilltools_content_revisions
          SET title=$2,graph=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING `+full,
          [rawId,title(rawTitle),checkedGraph(graph)]);
        await audit(client,user,rawId,updated.version,'edit');
        return ok(updated);
      });
      if (method==='POST'&&action&&own(transitions,action)) {
        const rule=transitions[action];
        return mutate(pool,user,rule.roles,async(client,role)=>{
          const {expectedVersion}=input(body,['expectedVersion']);
          const item=await locked(client,rawId,version(expectedVersion));
          if (item.status!==rule.from) throw transition('Действие недоступно для текущего статуса редакции.');
          if (action==='submit'&&role!=='administrator'&&item.authoredBy!==user.id) throw forbidden();
          if (action==='approve'||action==='reject') {
            const ownChanges=await client.query(`SELECT 1 FROM skilltools_admin_audit
              WHERE revision_id=$1 AND actor_user_id=$2 AND action IN ('create','edit') LIMIT 1`,[rawId,user.id]);
            if (item.authoredBy===user.id||ownChanges.rowCount) {
              throw new Problem(403,'REVIEW_REQUIRES_SECOND_PERSON','Свою редакцию должен проверить другой сотрудник.');
            }
          }
          if (action==='submit'||action==='publish') checkedGraph(item.graph);
          const {rows:[updated]}=await client.query(`UPDATE skilltools_content_revisions SET status=$2,
            version=version+1,updated_at=now(),
            reviewed_by=CASE WHEN $3='approve' THEN $4::uuid WHEN $3='reject' THEN NULL ELSE reviewed_by END,
            published_at=CASE WHEN $3='publish' THEN now() ELSE published_at END WHERE id=$1 RETURNING `+full,
            [rawId,rule.to,action,user.id]);
          await audit(client,user,rawId,updated.version,action);
          return ok(updated);
        });
      }
      return undefined;
    }
  };
}
