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
