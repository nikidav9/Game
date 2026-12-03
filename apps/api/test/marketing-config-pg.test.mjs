import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createApi} from '../src/http.mjs';
import {createCafeTuning,normalizeMarketingConfig} from '../src/marketing-config.mjs';
import {createOnboarding} from '../src/onboarding.mjs';
import {makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const db=process.env.TEST_DATABASE_URL;
const route='/admin/marketing-config';
const defaults=engine.DEFAULT_MARKETING_CONFIG;
test('café tuning validates strict field set, range, capacity and crisis limits',()=>{
  assert.deepEqual(normalizeMarketingConfig(defaults),defaults);
  for(const config of [{...defaults,other:1},{...defaults,grossMargin:0},{...defaults,seoDelay:'2'},
    {...defaults,maximumWeeklyAdBudget:50001},{...defaults,weeklyOperatingCosts:500001},
    {...defaults,maximumWeeklyAdBudget:100,crisisAdBudget:101},
    {...defaults,dailyCapacity:2,dailyBaseVisitors:3},{...defaults,averageCheck:1.5}]){
    assert.throws(()=>normalizeMarketingConfig(config),error=>error.code==='INVALID_MARKETING_CONFIG');
  }
  const {seoDelay,...missing}=defaults;
  assert.throws(()=>normalizeMarketingConfig(missing),error=>error.code==='INVALID_MARKETING_CONFIG');
});

test('PostgreSQL/HTTP: admin economy revisions are immutable, isolated, durable and pinned by new worlds',
  {timeout:25_000,skip:!db&&'Set TEST_DATABASE_URL'},async t=>{
  const scope='marketing_config_'+randomUUID().replaceAll('-','');
  const adminPool=makePool(db);
  await adminPool.query('CREATE SCHEMA '+scope);
  const target=new URL(db);
  target.searchParams.set('options','-csearch_path='+scope);
  const pool=makePool(target.href);
  let server;
  t.after(async()=>{
    server?.closeAllConnections();
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    await pool.end();
    await adminPool.query('DROP SCHEMA '+scope+' CASCADE');
    await adminPool.end();
  });
  await migrate(pool);
  server=createApi({store:postgresStore(pool),engine,cafeTuning:createCafeTuning(pool),onboarding:createOnboarding(pool,engine)});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(method,path,input,cookie,status=200,from=origin)=>{
    const headers={...(method==='GET'?{}:{origin:from}),...(cookie?{cookie}:{}),
      ...(input?{'content-type':'application/json'}:{})};
    const response=await fetch(origin+'/api/v1'+path,{method,headers,body:input?JSON.stringify(input):undefined});
    const data=await response.json();
    assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(data));
    return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const makeUser=label=>req('POST','/auth/register',{email:label+'@example.test',password:'synthetic only #'+randomUUID()},null,201);
  const admin=await makeUser('admin'), ordinary=await makeUser('player'), guest=await makeUser('guest');
  await pool.query("UPDATE skilltools_users SET role='administrator' WHERE id=$1",[admin.data.id]);
  await req('GET',route,null,null,401);
  await req('GET',route,null,ordinary.cookie,403);
  const patch=(config,expectedVersion,status=200,cookie=admin.cookie,from=origin)=>req('PATCH',route,{expectedVersion,config},cookie,status,from);
  assert.deepEqual((await req('GET',route,null,admin.cookie)).data,{version:0,config:defaults});
  const newWorld=(cookie,demoChoice)=>req('POST','/worlds',{trackId:'marketing',profile:{name:'Кофейня'},demoChoice},cookie,201);
  const old=(await newWorld(ordinary.cookie)).data;
  assert.equal(old.state.marketingConfigVersion,0);
  assert.equal(old.state.budget,50000);
  const custom={...defaults,initialBudget:22000,weeklyOperatingCosts:20000};
  await patch(custom,0,403,ordinary.cookie);
  await patch(custom,0,403,admin.cookie,'https://foreign.example.test');
  await patch({...custom,unknown:1},0,400);
  const result=await Promise.all([0,1].map(async()=> {
    const response=await fetch(origin+'/api/v1'+route,{method:'PATCH',headers:{origin,cookie:admin.cookie,'content-type':'application/json'},
      body:JSON.stringify({expectedVersion:0,config:custom})});
    return response.status;
  }));
  assert.deepEqual(result.sort(),[200,409]);
  assert.deepEqual((await req('GET',route,null,admin.cookie)).data,{version:1,config:custom});
  assert.deepEqual((await patch(custom,1)).data,{version:1,config:custom});
  const tuned=(await newWorld(ordinary.cookie)).data;
  assert.equal(tuned.state.marketingConfigVersion,1);
  assert.equal(tuned.state.budget,22000);
  const original=(await req('GET','/worlds/'+old.id,null,ordinary.cookie)).data;
  assert.deepEqual(original.state,old.state);
  const transferred=(await newWorld(guest.cookie,'nearby')).data;
  assert.equal(transferred.state.week,1);
  assert.deepEqual(transferred.state.config,defaults);
  const reset=(await patch(defaults,1)).data;
  assert.deepEqual(reset,{version:2,config:defaults});
  const {data:after}=await req('GET','/worlds/'+tuned.id,null,ordinary.cookie);
  assert.deepEqual(after.state,tuned.state);
  const {rows}=await pool.query('SELECT version,actor_user_id FROM skilltools_marketing_config_revisions ORDER BY version');
  assert.deepEqual(rows,[{version:1,actor_user_id:admin.data.id},{version:2,actor_user_id:admin.data.id}]);
  await assert.rejects(pool.query("UPDATE skilltools_marketing_config_revisions SET config='{}' WHERE version=1"),/immutable/);
  await assert.rejects(pool.query('DELETE FROM skilltools_marketing_config_revisions WHERE version=1'),/immutable/);
  await pool.query('DELETE FROM skilltools_users WHERE id=$1',[admin.data.id]);
  assert.equal((await pool.query('SELECT actor_user_id FROM skilltools_marketing_config_revisions WHERE version=1')).rows[0].actor_user_id,null);
});
