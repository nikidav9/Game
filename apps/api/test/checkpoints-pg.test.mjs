import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createCheckpoints} from '../src/checkpoints.mjs';
import {createApi} from '../src/http.mjs';
import {makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const db = process.env.TEST_DATABASE_URL;
const versionOneDecision = {
  audience:'students',channel:'local',offer:'combo',budget:3200,retention:'none',strategy:'balanced',
};
const versionTwoDecision = {
  audience:'office',channel:'social',offer:'quality',budget:4200,retention:'none',strategy:'growth',
};

test('checkpoint HTTP + PostgreSQL: owner-only metadata, immutable source, repeatable fork of committed state', {
  timeout:20_000,skip:!db&&'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL',
}, async t=>{
  const pool = makePool(db);
  const scope = randomUUID();
  await migrate(pool);
  const store = postgresStore(pool);
  const server = createApi({store,engine,checkpoints:createCheckpoints(pool)});
  t.after(async()=>{
    if(server.listening) await new Promise(resolve=>server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  async function req(path, data, {cookie,from=origin}={}) {
    const headers=cookie?{cookie}:{};
    if(data!==undefined) Object.assign(headers,{origin:from,'content-type':'application/json'});
    const response=await fetch(origin+'/api/v1'+path,data===undefined?{headers}:{
      method:'POST',headers,body:JSON.stringify(data),
    });
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  async function signup(which) {
    const result=await req('/auth/register',{email:scope+which+'@example.com',password:'test password with 19 spaces'});
    assert.equal(result.status,201);
    return {cookie:result.cookie};
  }
  const owner=await signup('owner');
  const foreign=await signup('other');
  const created=await req('/worlds',{profile:{name:'Хранитель'}},owner);
  assert.equal(created.status,201);
  const source=created.body;
  const root='/worlds/'+source.id;
  assert.equal((await req(root+'/snapshots')).status,401);
  assert.deepEqual((await req(root+'/snapshots',undefined,owner)).body,[]);
  assert.equal((await req(root+'/snapshots',undefined,foreign)).status,404);
  assert.equal((await req(root+'/restore',{version:1},foreign)).status,404);
  assert.equal((await req(root+'/restore',{version:1},{...owner,from:'https://test.invalid'})).status,403);
  for(const body of [{version:0},{version:-1},{version:1.2},{version:'1'},{version:2147483648},{version:1,state:{}},{}]) {
    const invalid=await req(root+'/restore',body,owner);
    assert.equal(invalid.status,400);
    assert.equal(invalid.body.code,'INVALID_SNAPSHOT_VERSION');
  }
  const absent=await req(root+'/restore',{version:1},owner);
  assert.equal(absent.status,404);
  assert.equal(absent.body.code,'SNAPSHOT_NOT_FOUND');

  async function advance(path,version,decision,key=randomUUID()) {
    const r=await req(path+'/advance',{expectedVersion:version,decision,idempotencyKey:key},owner);
    assert.equal(r.status,200);
    return r.body;
  }
  const originalKey=randomUUID();
  const old=await advance(root,0,versionOneDecision,originalKey);
  const newest=await advance(root,1,versionTwoDecision);
  const checkpoints=await req(root+'/snapshots',undefined,owner);
  assert.equal(checkpoints.status,200);
  assert.deepEqual(checkpoints.body.map(({version,period,chapter})=>({version,period,chapter})),[
    {version:2,period:2,chapter:newest.state.chapter},{version:1,period:1,chapter:old.state.chapter},
  ]);
  assert.ok(checkpoints.body.every(item=>Object.keys(item).sort().join(',')==='chapter,createdAt,period,version'
    && Number.isFinite(Date.parse(item.createdAt))));
  const forkResult=await req(root+'/restore',{version:1},owner);
  assert.equal(forkResult.status,201);
  const fork=forkResult.body;
  assert.notEqual(fork.id,source.id);
  assert.equal(fork.version,0);
  assert.deepEqual(fork.profile,old.profile);
  assert.deepEqual(fork.state,old.state);
  assert.deepEqual((await req(root,undefined,owner)).body,newest);
  const forkPath='/worlds/'+fork.id;
  assert.deepEqual((await req(forkPath+'/snapshots',undefined,owner)).body,[],'Historical reports are not copied as decision receipts');
  const branch=await advance(forkPath,0,{...versionTwoDecision,budget:900},originalKey);
  assert.equal(branch.version,1,'Original request key is available in independent fork');
  assert.equal(branch.state.week,2,'History period continues rather than restarting');
  assert.notDeepEqual(branch.state,newest.state);
  assert.equal((await req(forkPath+'/snapshots',undefined,owner)).body[0].period,2);
  assert.deepEqual((await req(root,undefined,owner)).body,newest);
  const refork=await req(forkPath+'/restore',{version:1},owner);
  assert.equal(refork.status,201);
  assert.equal(refork.body.version,0);
  assert.deepEqual(refork.body.state,branch.state);
  assert.equal((await req('/worlds/'+refork.body.id,undefined,foreign)).status,404);
});
