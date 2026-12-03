import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createApi} from '../src/http.mjs';
import {createCheckpoints} from '../src/checkpoints.mjs';
import {createExperience} from '../src/experience.mjs';
import {databaseIsReady,makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';
import {cafeDemoChoices} from '../../../content/cafe-demo.mjs';

const db=process.env.TEST_DATABASE_URL;
const suite=(label,fn)=>test(label,{timeout:15_000,skip:!db&&'Set TEST_DATABASE_URL for PostgreSQL integration'},fn);
const password='synthetic local campaign pause test';

async function harness(t,gradeTech){
  const pool=makePool(db),scope=randomUUID();
  await migrate(pool);
  const server=createApi({store:postgresStore(pool),engine,gradeTech,checkpoints:createCheckpoints(pool),experience:createExperience(pool)});
  t.after(async()=>{
    server.closeAllConnections();
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(method,path,options={})=>{
    const {cookie,input,from=origin}=options;
    const headers=cookie?{cookie}:{};
    if(method!=='GET')headers.origin=from;
    if(input!==undefined)headers['content-type']='application/json';
    const response=await fetch(origin+'/api/v1'+path,{method,headers,body:input===undefined?undefined:JSON.stringify(input)});
    return {status:response.status,data:response.status===204?undefined:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  return {pool,req,async login(label,action='register'){
    const result=await req('POST','/auth/'+action,{input:{email:scope+'-'+label+'@example.com',password}});
    assert.equal(result.status,action==='register'?201:200);
    return result.cookie;
  }};
}
const turn=(decision,expectedVersion)=>({decision,expectedVersion,idempotencyKey:randomUUID()});

suite('database readiness requires every known migration, not merely a high version',async()=>{
  const pool=makePool(db);
  try{
    const conn=await pool.connect();
    try{
      await conn.query('BEGIN');
      // pg_temp takes precedence on this connection only. Other test files
      // and the production-shaped migration ledger are untouched.
      await conn.query('CREATE TEMP TABLE skilltools_migrations(version integer PRIMARY KEY) ON COMMIT DROP');
      await conn.query('INSERT INTO pg_temp.skilltools_migrations SELECT generate_series(1,13)');
      assert.equal(await databaseIsReady(conn),false);
      await conn.query('INSERT INTO pg_temp.skilltools_migrations VALUES(14),(999)');
      await conn.query('DELETE FROM pg_temp.skilltools_migrations WHERE version=7');
      assert.equal(await databaseIsReady(conn),false);
      await conn.query('INSERT INTO pg_temp.skilltools_migrations VALUES(7)');
      assert.equal(await databaseIsReady(conn),true);
    }finally{
      try{await conn.query('ROLLBACK')}finally{conn.release()}
    }
  }finally{await pool.end()}
});

suite('world pause is private, versioned and does not change progress or confirmed receipts',async t=>{
  const {pool,req,login}=await harness(t);
  const cookie=await login('owner'),outsider=await login('outsider');
  const world=(await req('POST','/worlds',{cookie,input:{}})).data;
  const another=(await req('POST','/worlds',{cookie,input:{trackId:'agency'}})).data;
  const base='/worlds/'+world.id;
  const pause=(paused,expectedVersion,options={})=>req('PATCH',base+'/pause',{cookie,input:{paused,expectedVersion},...options});
  const play=input=>req('POST',base+'/advance',{cookie,input});
  assert.equal(world.paused,false);
  assert.equal((await pause(true,0,{cookie:undefined})).status,401);
  assert.equal((await pause(true,0,{cookie:outsider})).status,404);
  assert.equal((await pause(true,0,{from:'https://outside.invalid'})).status,403);
  assert.equal((await pause('true',0)).status,400);
  assert.equal((await pause(true,0.5)).status,400);
  assert.equal((await pause(true,0,{input:{paused:true,expectedVersion:0,state:{week:12}}})).status,400);
  const initial=turn(cafeDemoChoices[0].decision,0);
  const committed=await play(initial);
  assert.equal(committed.status,200);
  assert.equal(committed.data.version,1);
  const recordsBefore=(await req('GET',base+'/snapshots',{cookie})).data;
  const mutation=await pause(true,1);
  assert.equal(mutation.status,200);
  assert.deepEqual(mutation.data,{...committed.data,paused:true,version:2});
  assert.deepEqual((await pause(true,2)).data,mutation.data);
  assert.equal((await pause(false,1)).data.code,'VERSION_CONFLICT');
  assert.equal((await play(turn(cafeDemoChoices[1].decision,2))).data.code,'WORLD_PAUSED');
  assert.equal((await play({...initial,decision:cafeDemoChoices[1].decision})).data.code,'KEY_REUSED');
  assert.deepEqual((await play(initial)).data,committed.data);
  assert.deepEqual((await req('GET',base+'/snapshots',{cookie})).data,recordsBefore);
  const loggedInAgain=await login('owner','login');
  const listed=(await req('GET','/worlds',{cookie:loggedInAgain})).data;
  assert.equal(listed.find(x=>x.id===world.id).paused,true);
  assert.equal(listed.find(x=>x.id===another.id).paused,false);
  assert.deepEqual((await req('GET',base+'/state',{cookie:loggedInAgain})).data,mutation.data);
  assert.deepEqual((await pause(false,2)).data,{...committed.data,version:3});
  assert.equal((await play(turn(cafeDemoChoices[1].decision,2))).data.code,'VERSION_CONFLICT');
  const continued=await play(turn(cafeDemoChoices[1].decision,3));
  assert.equal(continued.status,200);
  assert.equal(continued.data.version,4);
  assert.equal(continued.data.state.week,2);
  assert.deepEqual((await req('GET',base+'/snapshots',{cookie})).data.map(row=>[row.version,row.period]),[[4,2],[1,1]]);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM skilltools_decisions WHERE world_id=$1',[world.id])).rows[0].n,2);
});

suite('cross-session pause prevents a pending grader committing and skips later grading',async t=>{
  let gradeStarted,releaseGrade,grades=0;
  const started=new Promise(resolve=>{gradeStarted=resolve;});
  const gate=new Promise(resolve=>{releaseGrade=resolve;});
  const {req,login}=await harness(t,async()=>{
    grades++;gradeStarted();
    await gate;
    return {passed:true,message:'Учебный ответ проверен.'};
  });
  const first=await login('grader'),second=await login('grader','login');
  assert.notEqual(first,second);
  const world=(await req('POST','/worlds',{cookie:first,input:{trackId:'python'}})).data;
  const base='/worlds/'+world.id;
  const decision={optionId:'guard',source:'def total(price_kopecks, quantity):\n    return price_kopecks * quantity'};
  const input=turn(decision,0);
  const pending=req('POST',base+'/advance',{cookie:first,input});
  try{
    await Promise.race([started,pending.then(result=>{throw new Error('Grader not reached: '+result.status);})]);
    const paused=await req('PATCH',base+'/pause',{cookie:second,input:{paused:true,expectedVersion:0}});
    assert.equal(paused.status,200);
    assert.deepEqual(paused.data.state,world.state);
    assert.equal(paused.data.version,1);
  }finally{releaseGrade();}
  assert.equal((await pending).data.code,'WORLD_PAUSED');
  const whilePaused=await req('POST',base+'/advance',{cookie:first,input:turn(decision,1)});
  assert.equal(whilePaused.data.code,'WORLD_PAUSED');
  assert.equal(grades,1);
  assert.deepEqual((await req('GET',base+'/snapshots',{cookie:second})).data,[]);
  assert.equal((await req('PATCH',base+'/pause',{cookie:second,input:{paused:false,expectedVersion:1}})).status,200);
  const stale=await req('POST',base+'/advance',{cookie:first,input});
  assert.equal(stale.data.code,'VERSION_CONFLICT');
  assert.equal(grades,1);
  const success=await req('POST',base+'/advance',{cookie:first,input:turn(decision,2)});
  assert.equal(success.status,200);
  assert.equal(success.data.state.period,1);
  assert.equal(success.data.version,3);
  assert.equal(grades,2);
});
