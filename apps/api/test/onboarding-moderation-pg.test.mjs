import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createApi} from '../src/http.mjs';
import {createOnboarding} from '../src/onboarding.mjs';
import {createModeration} from '../src/moderation.mjs';
import {createSupport} from '../src/support.mjs';
import {createCheckpoints} from '../src/checkpoints.mjs';
import {createExperience} from '../src/experience.mjs';
import {makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';
import {cafeDemoChoices} from '../../../content/cafe-demo.mjs';

const db=process.env.TEST_DATABASE_URL;
const password='private synthetic task password';
const suite=(label,run)=>test(label,{timeout:15_000,skip:!db&&'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'},run);
const decision=cafeDemoChoices[0].decision;

async function harness(t,{gradeTech}={}) {
  const pool=makePool(db);
  const scope=randomUUID();
  await migrate(pool);
  const store=postgresStore(pool);
  const server=createApi({store,engine,gradeTech,onboarding:createOnboarding(pool,engine),moderation:createModeration(pool),support:createSupport(pool),
    checkpoints:createCheckpoints(pool),experience:createExperience(pool)});
  t.after(async()=>{
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(method,path,{input,cookie,from=origin}={})=>{
    const headers=cookie?{cookie}:{};
    if(method!=='GET')headers.origin=from;
    if(input!==undefined)headers['content-type']='application/json';
    const response=await fetch(origin+'/api/v1'+path,{method,headers,body:input===undefined?undefined:JSON.stringify(input)});
    return {status:response.status,data:response.status===204?undefined:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const register=async(label,role='user')=>{
    const result=await req('POST','/auth/register',{input:{email:scope+'-'+label+'@example.com',password}});
    assert.equal(result.status,201);
    if(role!=='user')await pool.query('UPDATE skilltools_users SET role=$2 WHERE id=$1',[result.data.id,role]);
    return {...result,auth:{cookie:result.cookie}};
  };
  return {pool,store,req,register};
}

suite('guest cafe transfer re-simulates exactly one preset, checkpoints the turn, rejects overwrite and retries safely',async t=>{
  const {pool,req,register}=await harness(t);
  const guest=await register('guest');
  const old=await register('existing');
  const next=await register('next');
  const payload={trackId:'marketing',profile:{name:'Кира',profession:'marketing',campaign:'cafe'},demoChoice:'nearby'};
  const create=(input,who)=>req('POST','/worlds',{input,...who.auth});
  assert.equal((await req('POST','/worlds',{input:payload})).status,401);
  assert.equal((await req('POST','/worlds',{input:payload,...guest.auth,from:'https://wrong.example'})).status,403);
  assert.equal((await create({...payload,demoChoice:'impossible'},guest)).data.code,'INVALID_DEMO_CHOICE');
  assert.equal((await create({...payload,trackId:'python'},guest)).status,400);
  assert.equal((await create({...payload,state:{week:100,budget:99999}},guest)).status,400);
  const results=await Promise.all([create(payload,guest),create(payload,guest)]);
  assert.deepEqual(results.map(r=>r.status),[201,201]);
  const first=results[0].data;
  assert.equal(first.id,results[1].data.id);
  assert.equal(first.version,1);
  assert.equal(first.profile.name,'Кира');
  const expected=JSON.parse(JSON.stringify(engine.advanceWorld(engine.initialWorld(),decision)));
  assert.deepEqual(first.state,expected);
  assert.equal((await req('GET','/worlds',guest.auth)).data.length,1);
  const history=await req('GET','/worlds/'+first.id+'/snapshots',guest.auth);
  assert.equal(history.data[0].version,1);
  assert.equal(history.data[0].period,1);
  assert.equal((await create({...payload,demoChoice:'wide'},guest)).data.code,'DEMO_ALREADY_TRANSFERRED');
  const progressed=await req('POST','/worlds/'+first.id+'/advance',{...guest.auth,input:{
    decision,expectedVersion:1,idempotencyKey:randomUUID()
  }});
  assert.equal(progressed.status,200);
  assert.equal(progressed.data.version,2);
  const recovered=await create({...payload,profile:{name:'Нельзя изменить'}},guest);
  assert.equal(recovered.data.version,2);
  assert.equal(recovered.data.profile.name,'Кира');
  const existing=await create({},old);
  assert.equal(existing.status,201);
  assert.equal((await create(payload,old)).data.code,'CAFE_ALREADY_EXISTS');
  assert.equal((await req('GET','/worlds/'+existing.data.id,old.auth)).data.state.week,0);
  assert.equal((await pool.query('SELECT 1 FROM skilltools_onboarding_transfers WHERE user_id=$1',[old.data.id])).rowCount,0);
  const alt=await create({trackId:'agency'},next);
  assert.equal(alt.status,201);
  const wide=await create({...payload,demoChoice:'wide'},next);
  assert.equal(wide.status,201);
  assert.deepEqual(wide.data.state,JSON.parse(JSON.stringify(engine.advanceWorld(engine.initialWorld(),cafeDemoChoices[1].decision))));
});

suite('moderation needs an ordinary owner support case and admin; revocation, expiry and useful reads keep working',async t=>{
  const {pool,store,req,register}=await harness(t);
  const player=await register('player');
  const support=await register('support','support');
  const admin=await register('administrator','administrator');
  const other=await register('other','administrator');
  const makeCase=async who=>{
    const res=await req('POST','/support/cases',{...who.auth,input:{subject:'Проверка',message:'Синтетическое обращение'}});
    assert.equal(res.status,201);
    return res.data.id;
  };
  const caseId=await makeCase(player), otherCase=await makeCase(player), staffCase=await makeCase(support), ownCase=await makeCase(admin);
  const path=id=>'/admin/support/cases/'+id+'/game-restriction';
  const world=(await req('POST','/worlds',{...player.auth,input:{}})).data;
  const initial=await req('POST','/worlds/'+world.id+'/advance',{...player.auth,input:{decision,expectedVersion:0,idempotencyKey:randomUUID()}});
  assert.equal(initial.status,200);
  assert.equal((await req('GET',path(caseId),support.auth)).status,403);
  assert.equal((await req('GET',path(caseId),player.auth)).status,403);
  assert.equal((await req('GET',path(ownCase),admin.auth)).data.eligible,false);
  assert.equal((await req('GET',path(staffCase),admin.auth)).data.eligible,false);
  const input={reason:'  Причина \u202e из документа',durationHours:1};
  assert.equal((await req('POST',path(ownCase),{...admin.auth,input})).data.code,'RESTRICTION_NOT_ELIGIBLE');
  assert.equal((await req('POST',path(staffCase),{...admin.auth,input})).status,403);
  assert.equal((await req('POST',path(caseId),{...admin.auth,input,from:'https://other.invalid'})).status,403);
  assert.equal((await req('POST',path(caseId),{...admin.auth,input:{...input,durationHours:720}})).status,400);
  assert.equal((await req('POST',path(caseId),{...admin.auth,input:{...input,reason:'x'}})).status,400);
  const racing=await Promise.all([req('POST',path(caseId),{...admin.auth,input}),req('POST',path(caseId),{...other.auth,input})]);
  assert.deepEqual(racing.map(r=>r.status).sort(),[200,409]);
  const applied=racing.find(r=>r.status===200).data;
  assert.equal(applied.restriction.reason,'Причина из документа');
  assert.equal(applied.history[0].action,'apply');
  assert.equal(applied.restriction.caseId,caseId);
  assert.equal(Date.parse(applied.restriction.expiresAt)-Date.parse(applied.restriction.createdAt),3_600_000);
  const invalidAdvance=await req('POST','/worlds/'+world.id+'/advance',{...player.auth,input:{decision,expectedVersion:1,idempotencyKey:randomUUID()}});
  assert.equal(invalidAdvance.data.code,'GAME_RESTRICTED');
  assert.equal(invalidAdvance.data.expiresAt,applied.restriction.expiresAt);
  assert.equal(Object.hasOwn(invalidAdvance.data,'reason'),false);
  assert.deepEqual((await req('GET','/me/game-restriction',player.auth)).data,{restriction:{expiresAt:applied.restriction.expiresAt}});
  assert.deepEqual((await req('GET','/me/game-restriction',support.auth)).data,{restriction:null});
  assert.equal((await req('POST','/worlds',{...player.auth,input:{}})).status,403);
  assert.equal((await req('POST','/worlds/'+world.id+'/restore',{...player.auth,input:{version:1}})).status,403);
  await assert.rejects(createCheckpoints(pool)({user:{id:player.data.id},method:'POST',path:'/worlds/'+world.id+'/restore',body:{version:1}}),
    {code:'GAME_RESTRICTED'});
  assert.equal((await req('POST','/learning/tasks/fictional/attempts',{...player.auth,input:{}})).data.code,'GAME_RESTRICTED');
  assert.equal((await req('POST','/me/entitlements/pro-preview',{...player.auth,input:{}})).data.code,'GAME_RESTRICTED');
  await assert.rejects(store.createWorld(player.data.id,{name:'Игрок',profession:'marketing',campaign:'cafe'},engine.initialWorld()),
    {code:'GAME_RESTRICTED'});
  assert.equal((await req('GET','/worlds',player.auth)).data[0].version,1);
  assert.equal((await req('GET','/worlds/'+world.id+'/snapshots',player.auth)).status,200);
  assert.equal((await req('POST','/support/cases/'+caseId+'/replies',{...player.auth,input:{message:'Хочу обжаловать'}})).status,200);
  assert.equal((await req('POST','/me/export',player.auth)).status,200);
  assert.equal((await req('PATCH','/me/settings',{...player.auth,input:{sound:false}})).status,200);
  const revoke={reason:'Проверено и снято',expectedRestrictionId:applied.restriction.id};
  assert.equal((await req('POST',path(otherCase)+'/revoke',{...admin.auth,input:{...revoke,expectedRestrictionId:randomUUID()}})).data.code,'RESTRICTION_VERSION_CONFLICT');
  const revoked=await req('POST',path(otherCase)+'/revoke',{...admin.auth,input:revoke});
  assert.equal(revoked.data.restriction,null);
  assert.equal(revoked.data.history[0].action,'revoke');
  assert.equal(revoked.data.history[0].caseId,otherCase);
  assert.equal((await req('POST',path(otherCase)+'/revoke',{...admin.auth,input:revoke})).data.code,'RESTRICTION_NOT_ACTIVE');
  assert.equal((await req('POST','/worlds/'+world.id+'/advance',{...player.auth,input:{decision,expectedVersion:1,idempotencyKey:randomUUID()}})).status,200);
  const second=await req('POST',path(caseId),{...admin.auth,input});
  await pool.query(`UPDATE skilltools_game_restrictions SET created_at=now()-interval '2 hours',
    expires_at=now()-interval '1 hour' WHERE id=$1`,[second.data.restriction.id]);
  assert.equal((await req('GET',path(caseId),admin.auth)).data.restriction,null);
  assert.equal((await req('POST','/worlds',{...player.auth,input:{}})).status,201);
  assert.equal((await req('POST',path(caseId),{...admin.auth,input})).status,200);
  assert.equal((await req('DELETE','/me',{...player.auth,input:{currentPassword:password}})).status,204);
  assert.equal((await pool.query('SELECT id FROM skilltools_game_restrictions WHERE user_id=$1',[player.data.id])).rowCount,0);
});

function pausedAccountLock(pool,userId,t) {
  let entered,release;
  const acquired=new Promise(resolve=>{entered=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  t.after(release);
  const controlled={
    async connect() {
      const conn=await pool.connect();
      return {release:()=>conn.release(),query:async(sql,args)=>{
        const result=await conn.query(sql,args);
        if(sql==='SELECT id FROM skilltools_users WHERE id=$1 FOR UPDATE'&&args?.[0]===userId) {
          entered();
          await gate;
        }
        return result;
      }};
    }
  };
  return {acquired,release,controlled};
}

suite('regular first cafe and demo transfer serialize on the same account lock',async t=>{
  const {pool,req,register}=await harness(t);
  const regularFirst=await register('regular-first');
  const profile={name:'Кира',profession:'marketing',campaign:'cafe'};
  const normalGate=pausedAccountLock(pool,regularFirst.data.id,t);
  const regularRun=postgresStore(normalGate.controlled).createWorld(regularFirst.data.id,profile,engine.initialWorld());
  await Promise.race([normalGate.acquired,regularRun.then(()=>{throw new Error('ordinary launch did not acquire the expected lock');})]);
  const pendingImport=req('POST','/worlds',{...regularFirst.auth,input:{trackId:'marketing',profile,demoChoice:'nearby'}});
  normalGate.release();
  const created=await regularRun;
  assert.equal((await pendingImport).data.code,'CAFE_ALREADY_EXISTS');
  assert.equal((await req('GET','/worlds',regularFirst.auth)).data[0].id,created.id);
  assert.equal((await pool.query('SELECT 1 FROM skilltools_onboarding_transfers WHERE user_id=$1',[regularFirst.data.id])).rowCount,0);

  const importedFirst=await register('import-first');
  const importGate=pausedAccountLock(pool,importedFirst.data.id,t);
  const importRun=createOnboarding(importGate.controlled,engine).transferCafe(importedFirst.data.id,profile,'wide');
  await Promise.race([importGate.acquired,importRun.then(()=>{throw new Error('demo did not acquire the expected lock');})]);
  const newRun=req('POST','/worlds',{...importedFirst.auth,input:{trackId:'marketing',profile}});
  importGate.release();
  const imported=await importRun;
  // A distinct explicit fresh run is allowed after a committed transfer.
  const second=await newRun;
  assert.equal(imported.state.week,1);
  assert.equal(second.data.state.week,0);
  assert.notEqual(imported.id,second.data.id);
  assert.equal((await req('GET','/worlds',importedFirst.auth)).data.length,2);
  assert.equal((await pool.query('SELECT 1 FROM skilltools_onboarding_transfers WHERE user_id=$1',[importedFirst.data.id])).rowCount,1);
});

suite('in-flight grade cannot advance a world after moderation commits',async t=>{
  let startGrade,finishGrade;
  const graderEntered=new Promise(resolve=>{startGrade=resolve;});
  const graderGate=new Promise(resolve=>{finishGrade=resolve;});
  t.after(finishGrade);
  const {req,register}=await harness(t,{gradeTech:async()=>{
    startGrade();
    await graderGate;
    return {passed:true,message:'Тестовая проверка принята.'};
  }});
  const player=await register('grade-player');
  const admin=await register('grade-admin','administrator');
  const ticket=await req('POST','/support/cases',{...player.auth,input:{subject:'Проверка',message:'Синтетическое обращение'}});
  const created=await req('POST','/worlds',{...player.auth,input:{trackId:'python'}});
  assert.equal(created.status,201);
  const world=created.data;
  const turn=req('POST','/worlds/'+world.id+'/advance',{...player.auth,input:{
    decision:{optionId:'guard',source:'def total(price_kopecks, quantity):\n    return price_kopecks * quantity'},
    expectedVersion:0,idempotencyKey:randomUUID()
  }});
  await Promise.race([graderEntered,turn.then(result=>{throw new Error('grader not reached: '+result.status);})]);
  const applied=await req('POST','/admin/support/cases/'+ticket.data.id+'/game-restriction',{...admin.auth,input:{
    reason:'Проверка одновременного изменения',durationHours:1
  }});
  assert.equal(applied.status,200);
  finishGrade();
  assert.equal((await turn).data.code,'GAME_RESTRICTED');
  assert.equal((await req('GET','/worlds/'+world.id,player.auth)).data.version,0);
});
