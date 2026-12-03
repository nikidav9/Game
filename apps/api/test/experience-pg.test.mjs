import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../src/http.mjs';
import {createExperience} from '../src/experience.mjs';
import {createCheckpoints} from '../src/checkpoints.mjs';
import {makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';
const url=process.env.TEST_DATABASE_URL;
const graph=(ending)=>({
  entry:'start',skills:[{id:'brief',title:'Бриф'}],
  nodes:[
    {id:'start',title:'Начало',body:'Начни с приоритетов.',skills:['brief'],next:['review']},
    {id:'review',title:'Решение',body:'Сравни две метрики.',skills:['brief'],next:['end']},
    {id:'end',title:'Финал',body:ending,terminal:true},
  ],
});
const pass='Portfolio isolated fixture 2026';
async function session(t){
  const pool=makePool(url);await migrate(pool);
  const api=createApi({store:postgresStore(pool),engine,experience:createExperience(pool),checkpoints:createCheckpoints(pool)});
  await new Promise(resolve=>api.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{api.closeAllConnections();await new Promise(resolve=>api.close(resolve));await pool.end()});
  const base='http://127.0.0.1:'+api.address().port;
  const req=async(method,path,body,cookie='',status=200)=>{
    const res=await fetch(base+'/api/v1'+path,{method,headers:{Origin:base,Cookie:cookie,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
    const data=res.status===204?null:await res.json();
    assert.equal(res.status,status,method+' '+path+' '+JSON.stringify(data));
    return {data,res,cookie:res.headers.getSetCookie()[0]?.split(';')[0]??''};
  };
  const createUser=()=>req('POST','/auth/register',{email:'exp-'+randomUUID()+'@example.test',password:pass},'',201);
  return {pool,req,createUser};
}
test('published world authorized start, private replies, pinned story after archive/republication and checkpoint', {skip:!url},async t=>{
  const {pool,req,createUser}=await session(t);
  const slug='x-'+randomUUID(), old=randomUUID(), next=randomUUID(), draft=randomUUID();
  await pool.query("INSERT INTO skilltools_content_revisions(id,slug,revision,title,graph,status,published_at) VALUES($1,$2,1,'Старая',$3,'published',now()),($4,$2,3,'Черновик',$3,'draft',null)",[old,slug,graph('Старое завершение'),draft]);
  const {cookie}=await createUser();
  const catalog=await req('GET','/campaigns/published');
  assert.equal(catalog.data.some(x=>x.revisionId===old),true);
  assert.equal(catalog.data.some(x=>x.revisionId===draft),false);
  await req('POST','/worlds',{trackId:'authored',revisionId:draft,profile:{name:'Тест'}},cookie,404);
  let w=(await req('POST','/worlds',{trackId:'authored',revisionId:old,profile:{name:'Тест'}},cookie,201)).data;
  assert.ok(!JSON.stringify(w).includes('Старое завершение'));
  assert.ok(!JSON.stringify(w).includes('graphHash'));
  await pool.query("UPDATE skilltools_content_revisions SET status='archived' WHERE id=$1",[old]);
  await pool.query("INSERT INTO skilltools_content_revisions(id,slug,revision,title,graph,status,published_at) VALUES($1,$2,2,'Новая',$3,'published',now())",[next,slug,graph('Новое завершение')]);
  const latest=(await req('GET','/campaigns/published')).data.filter(x=>x.slug===slug);
  assert.deepEqual(latest.map(x=>x.revisionId),[next]);
  await req('POST','/worlds',{trackId:'authored',revisionId:old,profile:{name:'Тест'}},cookie,404);
  w=(await req('POST','/worlds/'+w.id+'/advance',{expectedVersion:w.version,idempotencyKey:randomUUID(),decision:{optionId:'review'}},cookie)).data;
  const fork=(await req('POST','/worlds/'+w.id+'/restore',{version:1},cookie,201)).data;
  assert.equal(fork.state.revisionId,old);assert.equal(fork.version,0);assert.ok(!JSON.stringify(fork).includes('graphHash'));
  w=(await req('POST','/worlds/'+w.id+'/advance',{expectedVersion:w.version,idempotencyKey:randomUUID(),decision:{optionId:'end'}},cookie)).data;
  assert.equal(w.state.status,'complete');assert.equal(w.state.episode.body??w.state.episode.lesson,'Старое завершение');
  const ownerExport=(await req('POST','/me/export',undefined,cookie)).data;
  assert.ok(!JSON.stringify(ownerExport).includes('graphHash'));
});
test('private practice grade and idempotence; consensual revocable public summary and entitlements', {skip:!url},async t=>{
  const {pool,req,createUser}=await session(t);
  const owner=await createUser(), foreign=await createUser();
  const bank=(await req('GET','/learning/tasks')).data;
  assert.ok(bank.length>=25);
  assert.ok(!bank.some(t=>Object.hasOwn(t,'correct')||Object.hasOwn(t,'solution')));
  const payload={taskId:'segment-need',answer:'morning',idempotencyKey:randomUUID()};
  const one=await req('POST','/learning/attempts',payload,owner.cookie,201);
  const replay=await req('POST','/learning/attempts',payload,owner.cookie,201);
  assert.equal(one.data.grade.passed,true);assert.deepEqual(one.data,replay.data);
  await req('POST','/learning/attempts',{...payload,answer:'city'},owner.cookie,409);
  assert.equal((await req('GET','/learning/progress',undefined,foreign.cookie)).data.skills.length,0);
  assert.equal((await req('GET','/learning/progress',undefined,owner.cookie)).data.skills[0].attempts,1);
  const world=(await req('POST','/worlds',{profile:{name:'Частное имя'}},owner.cookie,201)).data;
  await req('POST','/worlds/'+world.id+'/advance',{expectedVersion:0,idempotencyKey:randomUUID(),decision:{audience:'neighbors',channel:'local',offer:'quality',budget:3500,retention:'loyalty',strategy:'balanced'}},owner.cookie);
  await req('POST','/portfolio',{worldIds:[world.id]},owner.cookie,400);
  await req('POST','/portfolio',{worldIds:[world.id],acknowledgePublic:true},foreign.cookie,404);
  const link=(await req('POST','/portfolio',{worldIds:[world.id],acknowledgePublic:true},owner.cookie,201)).data;
  const visible=await req('GET','/portfolio/public/'+link.slug);
  assert.match(visible.res.headers.get('x-robots-tag'),/noindex/);
  assert.deepEqual(Object.keys(visible.data.projects[0]).sort(),['campaign','checkedLabs','completed','confirmedTurns']);
  assert.ok(!JSON.stringify(visible.data).includes('Частное имя'));
  await req('DELETE','/portfolio/'+link.id,undefined,foreign.cookie,404);
  await req('DELETE','/portfolio/'+link.id,undefined,owner.cookie,204);
  await req('GET','/portfolio/public/'+link.slug,undefined,'',404);
  await pool.query("INSERT INTO skilltools_entitlements(user_id,resource) VALUES($1,'pro-preview')",[owner.data.id]);
  assert.equal((await req('GET','/me/entitlements',undefined,owner.cookie)).data.entitlements.length,1);
  assert.equal((await req('GET','/plans')).data.billingEnabled,false);
  assert.deepEqual((await req('GET','/me/settings',undefined,owner.cookie)).data,{motion:null,sound:false});
  assert.deepEqual((await req('PATCH','/me/settings',{motion:false,sound:true},owner.cookie)).data,{motion:false,sound:true});
  assert.deepEqual((await req('PATCH','/me/settings',{motion:null},owner.cookie)).data,{motion:null,sound:true});
  await req('PATCH','/me/settings',{role:'administrator'},owner.cookie,400);
  assert.deepEqual((await req('GET','/me/settings',undefined,foreign.cookie)).data,{motion:null,sound:false});
  assert.ok((await req('GET','/professions')).data.length>40);
  assert.ok((await req('GET','/virtual-jobs/cafe')).data.educational);

});

test('free Pro deliberately activated per account and opens only credited workshop stages', {skip:!url},async t=>{
  const {pool,req,createUser}=await session(t);
  const owner=await createUser(), foreign=await createUser();
  await req('POST','/me/entitlements/pro-preview',undefined,'',401);
  await req('GET','/learning/pro/tasks',undefined,owner.cookie,403);
  const plans=(await req('GET','/plans')).data;
  assert.equal(plans.billingEnabled,false);
  assert.equal(plans.proPreviewAvailable,true);
  await req('POST','/me/entitlements/pro-preview',{userId:foreign.data.id,resource:'administrator'},owner.cookie,400);
  const first=(await req('POST','/me/entitlements/pro-preview',undefined,owner.cookie)).data;
  const second=(await req('POST','/me/entitlements/pro-preview',{},owner.cookie)).data;
  assert.deepEqual(first,second);
  assert.deepEqual(first,{plan:'pro-preview',billingEnabled:false,entitlements:[{resource:'pro-preview',expiresAt:null}]});
  const rows=await pool.query('SELECT count(*)::int AS n FROM skilltools_entitlements WHERE user_id=$1',[owner.data.id]);
  assert.equal(rows.rows[0].n,1);
  assert.equal((await req('GET','/me/entitlements',undefined,foreign.cookie)).data.plan,'free');
  await req('GET','/learning/pro/tasks',undefined,foreign.cookie,403);
  await req('GET','/billing/status',undefined,owner.cookie,404);
  const groups=(await req('GET','/learning/pro/tasks',undefined,owner.cookie)).data;
  assert.equal(groups.workshops.length,3); assert.equal(groups.tasks.length,3);
  assert.ok(!JSON.stringify(groups).includes('pro-net-channel'));
  const early={taskId:'pro-net-channel',answer:6400,idempotencyKey:randomUUID()};
  await req('POST','/learning/pro/attempts',early,owner.cookie,409);
  await req('POST','/learning/pro/attempts',early,foreign.cookie,403);
  const {proWorkshops}=await import('../../../content/pro-workshops.mjs');
  const {solutions}=await import('../../../packages/pro-workshops/solutions.mjs');
  for(const w of proWorkshops){
    for(const id of w.taskIds){
      const body={taskId:id,answer:solutions[id].expected,idempotencyKey:randomUUID()};
      const scored=(await req('POST','/learning/pro/attempts',body,owner.cookie,201)).data;
      assert.equal(scored.completed,true,id);assert.equal(scored.newlyCompleted,true,id);
      const replay=(await req('POST','/learning/pro/attempts',body,owner.cookie,201)).data;
      assert.deepEqual(replay,scored);
      const rehearse=(await req('POST','/learning/pro/attempts',{...body,idempotencyKey:randomUUID()},owner.cookie,201)).data;
      assert.equal(rehearse.newlyCompleted,false);
      assert.equal(scored.workshopCompleted,id===w.taskIds.at(-1));
    }
  }
  const relog=(await req('POST','/auth/login',{email:owner.data.email,password:pass})).cookie;
  const persisted=(await req('GET','/learning/pro/tasks',undefined,relog)).data;
  assert.equal(persisted.completed.length,12);assert.equal(persisted.tasks.length,12);
});

test('voluntary diagnostic and server-recorded hints preserve privacy and never advance worlds', {skip:!url},async t=>{
  const {pool,req,createUser}=await session(t);
  const learner=await createUser(), foreign=await createUser();
  const {getDiagnostic}=await import('../../../packages/learning/diagnostic.mjs');
  const {solutions}=await import('../../../packages/learning/solutions.mjs');
  const ref=(await req('GET','/learning/review-lessons')).data;
  assert.ok(ref.length>=25);assert.ok(ref.every(r=>r.term&&r.example&&r.mistake));
  const bank=(await req('GET','/learning/tasks')).data;
  assert.ok(!bank.some(r=>Object.hasOwn(r,'hints')));
  const first=bank.find(r=>r.id==='segment-need');
  assert.equal(first.hintCount,1);
  await req('POST','/learning/hints',{taskId:first.id,index:0},'',401);
  const hint=(await req('POST','/learning/hints',{taskId:first.id,index:0},learner.cookie)).data;
  assert.equal(typeof hint.text,'string');
  assert.deepEqual((await req('POST','/learning/hints',{taskId:first.id,index:0},learner.cookie)).data,hint);
  const grade=(await req('POST','/learning/attempts',{taskId:first.id,answer:solutions[first.id].expected,idempotencyKey:randomUUID()},learner.cookie,201)).data.grade;
  assert.equal(grade.passed,true);assert.equal(grade.hintsUsed,1);
  const repeated=(await req('POST','/learning/attempts',{taskId:first.id,answer:solutions[first.id].expected,idempotencyKey:randomUUID()},learner.cookie,201)).data.grade;
  assert.equal(repeated.hintsUsed,0);
  const views=await pool.query('SELECT total_reveals FROM skilltools_learning_hints WHERE user_id=$1',[learner.data.id]);
  assert.equal(views.rows[0].total_reveals,1);
  const baseline=(await req('GET','/learning/progress',undefined,learner.cookie)).data;
  const pub=(await req('GET','/learning/diagnostic/marketing')).data;
  assert.ok(pub.tasks.every(task=>!Object.hasOwn(task,'hints')&&!Object.hasOwn(task,'expected')));
  const answers=getDiagnostic('marketing').tasks.map(q=>({taskId:q.id,answer:solutions[q.id].expected}));
  await req('POST','/learning/diagnostic/marketing',{answers:answers.slice(0,1)},learner.cookie,400);
  const diagnosis=(await req('POST','/learning/diagnostic/marketing',{answers},learner.cookie)).data;
  assert.equal(diagnosis.score,100);
  assert.ok(diagnosis.recommendations.length>0);
  assert.ok(!Object.hasOwn(diagnosis,'xp')&&!Object.hasOwn(diagnosis,'rank'));
  assert.ok(diagnosis.results.every(item=>!Object.hasOwn(item,'answer')));
  assert.deepEqual((await req('GET','/learning/progress',undefined,learner.cookie)).data,baseline);
  assert.deepEqual((await req('GET','/worlds',undefined,learner.cookie)).data,[]);
  assert.deepEqual((await req('GET','/learning/diagnostics',undefined,foreign.cookie)).data,[]);
  const exported=(await req('POST','/me/export',undefined,learner.cookie)).data;
  assert.equal(exported.diagnostics[0].score,100);
});
