import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApi } from '../src/http.mjs';
import { makePool, migrate, postgresStore } from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';
import { marketingWorlds } from '../../../content/marketing-worlds.mjs';

const db=process.env.TEST_DATABASE_URL;
test('HTTP + PostgreSQL: five independent marketing-world routes with owner-only experience progression', {
  timeout:15_000, skip:!db && 'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'
},async(t) => {
  const pool=makePool(db);
  const scope=randomUUID();
  await migrate(pool);
  const server=createApi({store:postgresStore(pool),engine});
  t.after(async() => {
    if(server.listening) await new Promise(resolve=>server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(path,data,cookie) => {
    const headers=cookie?{cookie}:{};
    if(data!==undefined) Object.assign(headers,{origin,'content-type':'application/json'});
    const res=await fetch(origin+'/api/v1'+path,{method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data)});
    return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
  };
  const cookie=(await req('/auth/register',{email:scope+'-learner@example.com',password:'marketing scenario account'})).cookie;
  const peer=(await req('/auth/register',{email:scope+'-other@example.com',password:'marketing scenario account'})).cookie;
  const create=(trackId,withCookie=cookie) => req('/worlds',{trackId,profile:{name:'Кира',profession:'marketing',campaign:trackId}},withCookie);
  assert.deepEqual((await req('/auth/capabilities')).data,{emailActions:false,verificationRequired:false,oauthProviders:[]});
  assert.equal((await req('/auth/forgot-password',{email:scope+'-learner@example.com'})).status,202);
  assert.equal((await create('mobile-app')).data.code,'CAMPAIGN_LOCKED');
  assert.equal((await create('b2b')).status,403);
  const worlds={};
  for(const id of ['agency','online-school','store']) {
    const out=await create(id);
    assert.equal(out.status,201,JSON.stringify(out.data));
    assert.equal(out.data.profile.profession,'marketing');
    assert.equal(out.data.profile.campaign,id);
    assert.equal(out.data.state.trackId,id);
    assert.equal(out.data.state.period,0);
    worlds[id]=out.data;
  }
  assert.equal((await req('/worlds',{trackId:'agency',profile:{profession:'python',campaign:'agency'}},cookie)).status,400);
  const cafe=(await req('/worlds',{},cookie)).data;
  for(let turn=0;turn<4;turn++) {
    const out=await req('/worlds/'+cafe.id+'/advance',{
      decision:{audience:'students',channel:'local',offer:'combo',budget:1000,retention:'none',strategy:'balanced'},
      expectedVersion:turn,idempotencyKey:randomUUID()},cookie);
    assert.equal(out.status,200,JSON.stringify(out.data));
    if (turn===2) assert.equal((await create('mobile-app')).status,403);
    if (turn===3) {
      assert.equal(out.data.state.week,4);
      assert.equal(out.data.state.chapter,5);
    }
  }
  assert.equal((await create('b2b',peer)).status,403,'another account’s completed requirements do not unlock this account');
  for(const id of ['mobile-app','b2b']) {
    const out=await create(id);
    assert.equal(out.status,201,JSON.stringify(out.data));
    assert.equal(out.data.state.trackId,id);
    worlds[id]=out.data;
  }
  for(const [id,world] of Object.entries(worlds)) {
    const optionId=marketingWorlds[id].chapters[0].choices[0].id;
    const url='/worlds/'+world.id+'/advance';
    const action={expectedVersion:0,idempotencyKey:randomUUID(),decision:{optionId}};
    assert.equal((await req(url,action,peer)).status,404);
    assert.equal((await req(url,{...action,decision:{optionId,source:'unnecessary'}},cookie)).status,400);
    assert.equal((await req(url,{...action,decision:{optionId:'not-configured'}},cookie)).status,400);
    const change=await req(url,action,cookie);
    assert.equal(change.status,200,JSON.stringify(change.data));
    assert.equal(change.data.version,1);
    assert.equal(change.data.state.period,1);
    assert.notDeepEqual(change.data.state.metrics,world.state.metrics);
    assert.equal(Object.hasOwn(change.data.state.history[0],'grade'),false);
    assert.deepEqual((await req(url,action,cookie)).data,change.data);
  }
  const {data:list}=await req('/worlds',undefined,cookie);
  assert.equal(list.length,6);
  assert.equal(list.filter(w=>w.version===1).length,5);
  assert.equal(list.find(w=>w.id===cafe.id).state.week,4);
});
