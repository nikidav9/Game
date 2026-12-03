import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {Problem} from './problems.mjs';
import {practiceTasks} from '../../../content/practice-bank.mjs';
import {proWorkshops,proWorkshopTasks} from '../../../content/pro-workshops.mjs';
import {evaluateProWorkshop} from '../../../packages/pro-workshops/index.mjs';
import {professions,jobs} from '../../../content/catalog.mjs';
import {glossary} from '../../../content/marketing.mjs';
import {applyEvidence,evaluatePractice,readySkills,recommendedPractice} from '../../../packages/learning/index.mjs';
import {initialPublishedWorld,advancePublishedWorld,publicPublishedWorld,persistPublishedWorld,rehydratePublishedWorld} from '../../../packages/published-worlds/index.mjs';

const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const KEY=/^[A-Za-z0-9._:-]{8,128}$/;
const SLUG=/^[A-Za-z0-9_-]{32}$/;
const publishedCatalog='/campaigns/published';
const proPlans=Object.freeze([
  {id:'free',name:'Бесплатно',available:true,features:['Стартовые профессии','Все стандартные кампании','Редактор кода и сохранение','Справочник и практика']},
  {id:'pro',name:'Pro: бесплатный доступ',available:true,features:['Три дополнительные мастерские','12 продвинутых этапов','Проверка решений и сохранение прогресса']},
]);
const trackNames=Object.freeze({marketing:'Кофейня «Зерно»',python:'Python',javascript:'JavaScript',sql:'Аналитика SQL',agency:'Рекламное агентство','online-school':'Онлайн-школа',store:'Интернет-магазин','mobile-app':'Мобильное приложение',b2b:'B2B',uxui:'UX/UI-дизайн',devops:'DevOps','product-manager':'Product Manager',founder:'Предпринимательство',security:'Защита систем',authored:'Авторский сценарий'});
const found=(x)=>({status:200,data:x});
const invalid=(text)=>new Problem(400,'EXPERIENCE_INPUT',text);
const missing=()=>new Problem(404,'EXPERIENCE_NOT_FOUND','Запись не найдена.');
const taskById=new Map(practiceTasks.map(t=>[t.id,t]));
const paidTaskById=new Map(proWorkshopTasks.map(t=>[t.id,t]));
const workshopById=new Map(proWorkshops.map(w=>[w.id,w]));
const activeProSql="SELECT resource FROM skilltools_entitlements WHERE user_id=$1 AND resource='pro-preview' AND (expires_at IS NULL OR expires_at>now())";
const proRequired=()=>new Problem(403,'PRO_REQUIRED','Активируй бесплатный доступ Pro в своём аккаунте. Базовые кампании доступны без активации.');
const own=(o,k)=>Object.hasOwn(o,k);
const plain=(o)=>o&&typeof o==='object'&&!Array.isArray(o);
const canonical=(x)=>Array.isArray(x)?x.map(canonical):plain(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;

async function transaction(pool,callback){
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    const result=await callback(c);
    await c.query('COMMIT');
    return result;
  }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e}
  finally{c.release()}
}
const lock=(c,user,scope)=>c.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[user,scope]);
function positive(x){return Number.isSafeInteger(x)&&x>=0?x:0}
function publicProject(state){
  const raw=typeof state.trackId==='string'?state.trackId:'marketing';
  const track=own(trackNames,raw)?raw:'marketing';
  const rounds=positive(state.period??state.week);
  if(!rounds)return null;
  return {campaign:trackNames[track],completed:['won','completed','complete'].includes(state.status),confirmedTurns:rounds,
    checkedLabs:Array.isArray(state.history)?state.history.filter(r=>r?.grade?.passed===true).length:0};
}
export function normalizeAuthoredPayload(payload) {
  if(Array.isArray(payload))return payload.map(normalizeAuthoredPayload);
  if(!plain(payload))return payload;
  if(payload.state?.trackId==='authored')return {...payload,state:publicPublishedWorld(payload.state)};
  if(Array.isArray(payload.worlds))return {...payload,worlds:payload.worlds.map(normalizeAuthoredPayload)};
  return payload;
}
function safeProfile(input){
  if(!plain(input))throw invalid('Создай героя для авторского сценария.');
  const cleaned=typeof input.name==='string'?input.name.trim():'';
  if(!cleaned||cleaned.length>48||/[\u0000-\u001f\u007f]/.test(cleaned))throw invalid('Укажи имя героя (до 48 символов).');
  const profile={name:cleaned,profession:'authored',campaign:'authored'};
  for(const key of ['avatar','hair','hairColor','clothing','appearance','goal','level']){
    if(typeof input[key]==='string'&&input[key].length<=60&&!/[\u0000-\u001f\u007f]/.test(input[key]))profile[key]=input[key];
  }
  return profile;
}

export function createExperience(pool){
  async function publicRoute({method,path}){
    if(method!=='GET')return null;
    if(path===publishedCatalog){
      const {rows}=await pool.query(`SELECT id AS "revisionId",slug,title,revision,published_at AS "publishedAt",
        jsonb_array_length(graph->'nodes') AS episodes FROM skilltools_content_revisions
        WHERE status='published' ORDER BY published_at DESC,id LIMIT 60`);
      return found(rows);
    }
    if(path==='/plans')return found({billingEnabled:false,proPreviewAvailable:true,plans:proPlans});
    if(path==='/categories')return found([...new Set(professions.map(p=>p.category))].map(title=>({title})));
    if(path==='/professions')return found(professions);
    if(path==='/virtual-jobs')return found(jobs);
    if(path==='/learning/glossary')return found(glossary);
    const profession=/^\/professions\/([a-z0-9-]+)(\/campaigns)?$/.exec(path);
    if(profession) {
      const row=professions.find(p=>p.id===profession[1]);
      if(!row)throw missing();
      return found(profession[2]?jobs.filter(j=>j.professionId===row.id):row);
    }
    const job=/^\/virtual-jobs\/([a-z0-9-]+)$/.exec(path);
    if(job) {
      const row=jobs.find(j=>j.id===job[1]);
      if(!row)throw missing();
      return found(row);
    }
    if(path==='/learning/tasks')return found(practiceTasks);
    const match=/^\/portfolio\/public\/([^/]+)$/.exec(path);
    if(match){
      if(!SLUG.test(match[1]))throw missing();
      const {rows:[item]}=await pool.query('SELECT data FROM skilltools_public_portfolios WHERE slug=$1',[match[1]]);
      if(!item)throw missing();
      return found(item.data);
    }
    return null;
  }
  async function progress(userId){
    const {rows}=await pool.query('SELECT skill_id AS "skillId",model FROM skilltools_learning_progress WHERE user_id=$1 ORDER BY skill_id',[userId]);
    const mastered=rows.filter(r=>r.model?.mastery>=75).map(r=>r.skillId);
    const bySkill=Object.fromEntries(rows.map(r=>[r.skillId,r.model]));
    return {skills:rows.map(r=>({...r.model,skillId:r.skillId})),ready:readySkills(mastered),
      suggested:recommendedPractice(bySkill,new Date().toISOString()).slice(0,8).map(x=>({taskId:x.task.id,reviewDue:x.reviewDue}))};
  }
  async function attempt(userId,body){
    if(!plain(body)||typeof body.taskId!=='string'||!KEY.test(body.idempotencyKey??'')||!own(body,'answer'))throw invalid('Укажи задачу, ответ и ключ попытки.');
    const task=taskById.get(body.taskId);
    if(!task||task.answerType==='none')throw invalid('Открой практическую задачу в её кампании.');
    let packed;
    try{packed=JSON.stringify(canonical(body.answer))}catch{throw invalid('Ответ имеет неверный формат.')}
    if(!packed||Buffer.byteLength(packed)>6000)throw invalid('Ответ слишком большой.');
    const inputHash=createHash('sha256').update(body.taskId).update('\0').update(packed).digest('hex');
    return transaction(pool,async c=>{
      await lock(c,userId,'learning');
      const {rows:[prior]}=await c.query('SELECT input_hash,result FROM skilltools_learning_attempts WHERE user_id=$1 AND idempotency_key=$2',[userId,body.idempotencyKey]);
      if(prior){
        if(prior.input_hash!==inputHash)throw new Problem(409,'KEY_REUSED','Ключ уже использован для другой попытки.');
        return prior.result;
      }
      const {rows:[current]}=await c.query('SELECT model FROM skilltools_learning_progress WHERE user_id=$1 AND skill_id=$2',[userId,task.skillId]);
      let grade;
      try{grade=evaluatePractice(body.taskId,body.answer)}catch{throw invalid('Проверь формат ответа.')}
      if(!grade.valid)throw invalid('Проверь формат ответа.');
      const model=applyEvidence(current?.model??null,grade,new Date().toISOString());
      const result={grade,progress:{...model,skillId:task.skillId}};
      await c.query(`INSERT INTO skilltools_learning_progress(user_id,skill_id,model) VALUES($1,$2,$3)
        ON CONFLICT(user_id,skill_id) DO UPDATE SET model=EXCLUDED.model,updated_at=now()`,[userId,task.skillId,model]);
      await c.query('INSERT INTO skilltools_learning_attempts(user_id,idempotency_key,input_hash,task_id,result) VALUES($1,$2,$3,$4,$5)',[userId,body.idempotencyKey,inputHash,body.taskId,result]);
      await c.query('INSERT INTO skilltools_activity_days(user_id,active_on) VALUES($1,(now() AT TIME ZONE \'UTC\')::date) ON CONFLICT DO NOTHING',[userId]);
      return result;
    });
  }
  async function proProgress(userId){
    const active=await pool.query(activeProSql,[userId]);
    if(!active.rowCount)throw proRequired();
    const {rows}=await pool.query('SELECT task_id AS "taskId" FROM skilltools_pro_workshop_progress WHERE user_id=$1',[userId]);
    const completed=new Set(rows.map(r=>r.taskId));
    // Deliver a step only when its prerequisites are confirmed; future prompts
    // and all solutions remain out of the free bundles and responses.
    const available=proWorkshops.flatMap(w=>{
      const next=w.taskIds.find(id=>!completed.has(id));
      return [...w.taskIds.filter(id=>completed.has(id)),...(next?[next]:[])];
    });
    return {workshops:proWorkshops.map(w=>({id:w.id,title:w.title,track:w.track,brief:w.brief,tools:w.tools,steps:w.taskIds.length})),
      tasks:available.map(id=>paidTaskById.get(id)).filter(Boolean),completed:[...completed]};
  }
  async function proAttempt(userId,body){
    if(!plain(body)||typeof body.taskId!=='string'||!KEY.test(body.idempotencyKey??'')||!own(body,'answer'))throw invalid('Укажи этап, ответ и ключ попытки.');
    const task=paidTaskById.get(body.taskId);
    if(!task)throw missing();
    const workshop=workshopById.get(task.workshopId);
    const index=workshop.taskIds.indexOf(task.id);
    let packed;
    try{packed=JSON.stringify(canonical(body.answer))}catch{throw invalid('Ответ имеет неверный формат.')}
    if(!packed||Buffer.byteLength(packed)>6000)throw invalid('Ответ слишком большой.');
    const inputHash=createHash('sha256').update('pro:').update(task.id).update('\0').update(packed).digest('hex');
    return transaction(pool,async c=>{
      await lock(c,userId,'learning');
      if(!(await c.query(activeProSql,[userId])).rowCount)throw proRequired();
      const {rows:[prior]}=await c.query('SELECT input_hash,result FROM skilltools_learning_attempts WHERE user_id=$1 AND idempotency_key=$2',[userId,body.idempotencyKey]);
      if(prior){
        if(prior.input_hash!==inputHash)throw new Problem(409,'KEY_REUSED','Ключ уже использован для другой попытки.');
        return prior.result;
      }
      const {rows}=await c.query('SELECT task_id FROM skilltools_pro_workshop_progress WHERE user_id=$1 AND workshop_id=$2',[userId,workshop.id]);
      const done=new Set(rows.map(r=>r.task_id));
      if(!workshop.taskIds.slice(0,index).every(id=>done.has(id)))throw new Problem(409,'WORKSHOP_STEP_LOCKED','Сначала заверши предыдущий этап мастерской.');
      const grade=evaluateProWorkshop(task.id,body.answer);
      if(!grade?.valid)throw invalid('Проверь формат ответа.');
      let newlyCompleted=false;
      if(grade.passed){
        const inserted=await c.query('INSERT INTO skilltools_pro_workshop_progress(user_id,workshop_id,task_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[userId,workshop.id,task.id]);
        newlyCompleted=inserted.rowCount===1;
        done.add(task.id);
      }
      const result={grade,completed:done.has(task.id),newlyCompleted,workshopCompleted:workshop.taskIds.every(id=>done.has(id))};
      await c.query('INSERT INTO skilltools_learning_attempts(user_id,idempotency_key,input_hash,task_id,result) VALUES($1,$2,$3,$4,$5)',[userId,body.idempotencyKey,inputHash,task.id,result]);
      await c.query('INSERT INTO skilltools_activity_days(user_id,active_on) VALUES($1,(now() AT TIME ZONE \'UTC\')::date) ON CONFLICT DO NOTHING',[userId]);
      return result;
    });
  }
  async function authRoute({user,method,path,body}){
    if(path==='/learning/pro/tasks'&&method==='GET')return found(await proProgress(user.id));
    if(path==='/learning/pro/attempts'&&method==='POST')return {status:201,data:await proAttempt(user.id,body)};
    if((path==='/learning/progress'||path==='/me/skills')&&method==='GET')return found(await progress(user.id));
    if((path==='/me/progress'||path==='/me/achievements')&&method==='GET'){
      const {rows:[summary]}=await pool.query(`
        SELECT count(*)::int AS worlds,count(*) FILTER (WHERE state->>'status' IN ('complete','completed','won'))::int AS completed,
          COALESCE(sum(CASE WHEN jsonb_typeof(COALESCE(state->'period',state->'week'))='number'
            THEN (COALESCE(state->>'period',state->>'week'))::int ELSE 0 END),0)::int AS turns
        FROM skilltools_worlds WHERE user_id=$1`,[user.id]);
      if(path==='/me/progress')return found(summary);
      return found([{id:'first-turn',title:'Первый рабочий ход',unlocked:summary.turns>0},
        {id:'first-finish',title:'Кампания завершена',unlocked:summary.completed>0},
        {id:'two-careers',title:'Два учебных мира',unlocked:summary.worlds>1}]);
    }
    if(path==='/me/settings'&&method==='GET'){
      const {rows:[row]}=await pool.query('SELECT motion,sound FROM skilltools_preferences WHERE user_id=$1',[user.id]);
      return found(row??{motion:null,sound:false});
    }
    if(path==='/me/settings'&&method==='PATCH'){
      if(!plain(body)||!Object.keys(body).length||Object.keys(body).some(k=>!['motion','sound'].includes(k))||
        (own(body,'motion')&&body.motion!==null&&typeof body.motion!=='boolean')||(own(body,'sound')&&typeof body.sound!=='boolean'))
        throw invalid('Допустимы только настройки звука и анимации.');
      const {rows:[row]}=await pool.query(`INSERT INTO skilltools_preferences(user_id,motion,sound)
        VALUES($1,$2,COALESCE($3::boolean,false)) ON CONFLICT(user_id) DO UPDATE SET
          motion=CASE WHEN $4::boolean THEN $2 ELSE skilltools_preferences.motion END,
          sound=CASE WHEN $5::boolean THEN $3 ELSE skilltools_preferences.sound END,updated_at=now() RETURNING motion,sound`,
        [user.id,body.motion??null,body.sound??null,own(body,'motion'),own(body,'sound')]);
      return found(row);
    }
    if(path==='/learning/attempts'&&method==='POST')return {status:201,data:await attempt(user.id,body)};
    if(path==='/me/entitlements/pro-preview'&&method==='POST'){
      if(!plain(body)||Object.keys(body).length)throw invalid('Для бесплатного доступа не нужны платёжные данные и параметры.');
      await pool.query(`INSERT INTO skilltools_entitlements(user_id,resource,expires_at) VALUES($1,'pro-preview',NULL)
        ON CONFLICT(user_id,resource) DO UPDATE SET expires_at=NULL
        WHERE skilltools_entitlements.expires_at IS NOT NULL AND skilltools_entitlements.expires_at<=now()`,[user.id]);
      const {rows}=await pool.query('SELECT resource,expires_at AS "expiresAt" FROM skilltools_entitlements WHERE user_id=$1 AND (expires_at IS NULL OR expires_at>now())',[user.id]);
      return found({plan:'pro-preview',billingEnabled:false,entitlements:rows});
    }
    if(path==='/me/entitlements'&&method==='GET'){
      const {rows}=await pool.query('SELECT resource,expires_at AS "expiresAt" FROM skilltools_entitlements WHERE user_id=$1 AND (expires_at IS NULL OR expires_at>now())',[user.id]);
      return found({plan:rows.some(r=>r.resource==='pro-preview')?'pro-preview':'free',billingEnabled:false,entitlements:rows});
    }
    if(path==='/portfolio'&&method==='GET'){
      const {rows}=await pool.query('SELECT id,slug,created_at AS "createdAt" FROM skilltools_public_portfolios WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10',[user.id]);
      return found(rows);
    }
    if(path==='/portfolio'&&method==='POST'){
      if(!plain(body)||body.acknowledgePublic!==true||!Array.isArray(body.worldIds)||!body.worldIds.length||body.worldIds.length>20||
        !body.worldIds.every(id=>typeof id==='string'&&UUID.test(id))||new Set(body.worldIds).size!==body.worldIds.length)
        throw invalid('Выбери свои миры и подтверди, что ссылка будет доступна любому, у кого она есть.');
      return transaction(pool,async c=>{
        await lock(c,user.id,'portfolio');
        const {rows:[{count}]}=await c.query('SELECT count(*)::int AS count FROM skilltools_public_portfolios WHERE user_id=$1',[user.id]);
        if(count>=10)throw new Problem(409,'PORTFOLIO_LIMIT','Удали старую ссылку, прежде чем создавать новую.');
        const {rows}=await c.query('SELECT state FROM skilltools_worlds WHERE user_id=$1 AND id=ANY($2::uuid[])',[user.id,body.worldIds]);
        if(rows.length!==body.worldIds.length)throw missing();
        const projects=rows.map(r=>publicProject(r.state)).filter(Boolean);
        if(!projects.length)throw invalid('Нет подтверждённых ходов для портфолио.');
        const record={projects,label:'Учебные результаты в симуляциях SkillTools. Это не трудовой опыт и не официальная квалификация.'};
        const {rows:[link]}=await c.query(`INSERT INTO skilltools_public_portfolios(id,user_id,slug,data) VALUES($1,$2,$3,$4)
          RETURNING id,slug,created_at AS "createdAt"`,[randomUUID(),user.id,randomBytes(24).toString('base64url'),record]);
        return {status:201,data:link};
      });
    }
    const match=/^\/portfolio\/([^/]+)$/.exec(path);
    if(match&&method==='DELETE'){
      if(!UUID.test(match[1]))throw missing();
      const result=await pool.query('DELETE FROM skilltools_public_portfolios WHERE user_id=$1 AND id=$2',[user.id,match[1]]);
      if(!result.rowCount)throw missing();
      return {status:204,data:null};
    }
    return null;
  }
  async function startAuthored(userId,revisionId,profileInput){
    if(typeof revisionId!=='string'||!UUID.test(revisionId))throw missing();
    const profile=safeProfile(profileInput);
    return transaction(pool,async c=>{
      const {rows:[revision]}=await c.query(`SELECT id AS "revisionId",slug,title,revision,graph FROM skilltools_content_revisions
        WHERE id=$1 AND status='published' FOR SHARE`,[revisionId]);
      if(!revision)throw missing();
      const state=persistPublishedWorld(initialPublishedWorld(revision));
      const {rows:[world]}=await c.query(`INSERT INTO skilltools_worlds(id,user_id,profile,state)
        VALUES($1,$2,$3,$4) RETURNING id,state,version,profile`,[randomUUID(),userId,profile,state]);
      return normalizeAuthoredPayload(world);
    });
  }
  async function prepareAuthoredEvaluation(revisionId,decision){
    if(!plain(decision)||Object.keys(decision).length!==1||typeof decision.optionId!=='string')throw invalid('Выбери доступный переход.');
    const {rows:[revision]}=await pool.query(`SELECT graph FROM skilltools_content_revisions WHERE id=$1 AND published_at IS NOT NULL`,[revisionId]);
    if(!revision)throw new Problem(409,'REVISION_UNAVAILABLE','Редакция больше недоступна.');
    return (state,input)=>{
      if(state.revisionId!==revisionId)throw new Problem(409,'VERSION_CONFLICT','Редакция мира изменилась.');
      try{return persistPublishedWorld(advancePublishedWorld(rehydratePublishedWorld(state,revision.graph),input))}
      catch(error){if(error instanceof RangeError||error instanceof TypeError)throw invalid(error.message.slice(0,200));throw error}
    };
  }
  async function activity(userId){
    await pool.query('INSERT INTO skilltools_activity_days(user_id,active_on) VALUES($1,(now() AT TIME ZONE \'UTC\')::date) ON CONFLICT DO NOTHING',[userId]);
  }
  async function exported(userId){
    const {rows:links}=await pool.query('SELECT id,slug,data,created_at AS "createdAt" FROM skilltools_public_portfolios WHERE user_id=$1 ORDER BY created_at',[userId]);
    const {rows:[preferences]}=await pool.query('SELECT motion,sound FROM skilltools_preferences WHERE user_id=$1',[userId]);
    const {rows:workshopProgress}=await pool.query('SELECT workshop_id AS "workshopId",task_id AS "taskId",completed_at AS "completedAt" FROM skilltools_pro_workshop_progress WHERE user_id=$1 ORDER BY completed_at',[userId]);
    return {learning:await progress(userId),portfolioLinks:links,preferences:preferences??{motion:null,sound:false},workshopProgress};
  }
  return {publicRoute,authRoute,startAuthored,prepareAuthoredEvaluation,activity,exported,sanitize:normalizeAuthoredPayload};
}
