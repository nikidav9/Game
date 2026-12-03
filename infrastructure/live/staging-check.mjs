/** CI smoke client: pinned fixture certificate, hostname and IPv4 loopback, no redirects. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {setTimeout as delay} from 'node:timers/promises';

const [phase,rawPort,cert,stateFile]=process.argv.slice(2);
const port=Number(rawPort);
assert.ok(['seed','restore','runner-down'].includes(phase));
assert.ok(Number.isInteger(port)&&port>=1024&&port<=65535);
assert.ok(cert&&stateFile);
const domain='skilltools-staging.test';
const origin='https://'+domain;
const ca=await readFile(cert);
let cookie='';

function send(path,{method='GET',body,from=origin,attach=true}={}) {
  assert.ok(path.startsWith('/')&&!path.startsWith('//'));
  const payload=body===undefined?undefined:JSON.stringify(body);
  const headers={host:domain,origin:from,
    ...(cookie&&attach?{cookie}:{}),
    ...(payload!==undefined?{'content-type':'application/json','content-length':Buffer.byteLength(payload)}:{})};
  return new Promise((resolve,reject)=>{
    const req=request({
      host:'127.0.0.1',port,servername:domain,ca,rejectUnauthorized:true,
      checkServerIdentity:(_host,certificate)=>checkServerIdentity(domain,certificate),
      path,method,headers,signal:AbortSignal.timeout(8000),
    },response=>{
      const chunks=[];
      let bytes=0;
      response.on('data',chunk=>{
        bytes+=chunk.length;
        if(bytes>750_000)response.destroy(new Error('fixture response limit'));
        else chunks.push(chunk);
      });
      response.once('error',reject);
      response.once('end',()=>resolve({status:response.statusCode,headers:response.headers,
        text:Buffer.concat(chunks).toString('utf8')}));
    });
    req.once('error',reject);
    req.end(payload);
  });
}
async function api(path,method='GET',body,expected=200,options={}) {
  const result=await send('/api/v1'+path,{method,body,...options});
  assert.equal(result.status,expected,method+' '+path+' unexpected status');
  const set=result.headers['set-cookie']?.[0];
  if(set) {
    assert.match(set,/; HttpOnly/i);
    assert.match(set,/; SameSite=Strict/i);
    assert.match(set,/; Secure/i);
    cookie=set.split(';')[0];
  }
  return result.status===204?undefined:JSON.parse(result.text);
}
async function waitHealth(){
  const deadline=Date.now()+25_000;
  do {
    try {
      const probe=await api('/health');
      if(probe.ok===true)return;
    } catch { /* Expected briefly during API container restart. */ }
    await delay(350);
  } while (Date.now()<deadline);
  throw new Error('Public API liveness did not return after staging restart.');
}
const getWorld=id=>api('/worlds/'+id);
const newWorld=trackId=>api('/worlds','POST',{trackId,profile:{name:'Учебный профиль'}},201);
const action=(world,decision,expected=200)=>api('/worlds/'+world.id+'/advance','POST',
  {expectedVersion:world.version,idempotencyKey:randomUUID(),decision},expected);

await waitHealth();
if(phase==='seed'){
  const page=await send('/');
  assert.equal(page.status,200);
  assert.match(page.text,/<title>SkillTools/);
  assert.match(page.headers['strict-transport-security']??'',/max-age=/);
  const sw=await send('/sw.js');
  assert.equal(sw.status,200);
  assert.match(sw.headers['content-type']??'',/javascript/);
  for(const path of ['/api/v1/internal/readiness','/api/v1/internal/metrics']){
    const result=await send(path);
    assert.equal(result.status,404);
    assert.doesNotMatch(result.text,/skilltools_http_/);
  }

  const credentials={email:'staging-'+randomUUID()+'@example.test',password:'ephemeral-'+randomUUID()};
  assert.equal((await api('/auth/register','POST',credentials,403,{from:'https://other.test'})).code,'BAD_ORIGIN');
  const profile=await api('/auth/register','POST',credentials,201);
  assert.ok(cookie?.startsWith('skilltools_session='));
  assert.equal((await api('/me')).id,profile.id);

  const cafe=await newWorld('marketing');
  assert.equal(cafe.state.week,0);
  const adPlan={campaigns:[
    {id:'local',name:'Кофе рядом',audience:'neighbors',channel:'local',offer:'quality',budget:3500,active:true},
    {id:'office',name:'Завтрак в офис',audience:'office',channel:'search',offer:'combo',budget:2000,active:true},
    {id:'student',name:'Студенческое комбо',audience:'students',channel:'social',offer:'combo',budget:1000,active:false},
  ],retention:'loyalty',strategy:'balanced'};
  const cafeSaved=await action(cafe,adPlan);
  assert.equal(cafeSaved.version,1);
  assert.equal(cafeSaved.state.week,1);
  assert.equal(cafeSaved.state.history.length,1);
  const marketing=cafeSaved.state.history[0].metrics;
  assert.equal(marketing.spend,5500);
  assert.deepEqual(marketing.campaigns.map(({id,spend})=>[id,spend]),[['local',3500],['office',2000],['student',0]]);
  assert.equal(marketing.campaigns.reduce((sum,line)=>sum+line.conversions,0),marketing.conversions);

  const jsSource='<article><h2>Чайник</h2><p class="price">1 900 ₽</p><button>Заказать</button></article>';
  const sqlSource="SELECT id,product_id,quantity FROM orders WHERE status='paid' ORDER BY id";
  const pythonSource='def total(p, q):\n    return p * q';
  const checks=[
    ['python','guard',pythonSource],['javascript','responsive',jsSource],['sql','paid',sqlSource],
  ];
  const worlds=[cafeSaved];
  for(const [trackId,optionId,source] of checks){
    const world=await newWorld(trackId);
    if(trackId==='python'){
      const bad=await action(world,{optionId,source:'def total(p, q):\n    return 0'},422);
      assert.equal(bad.code,'TASK_NOT_PASSED');
      assert.equal((await getWorld(world.id)).version,0);
    }
    const saved=await action(world,{optionId,source});
    assert.equal(saved.version,1);
    assert.equal(saved.state.period,1);
    assert.equal(saved.state.history[0].grade.passed,true);
    assert.ok(!JSON.stringify(saved).includes(JSON.stringify(source).slice(1,-1)));
    worlds.push(saved);
  }
  await api('/auth/logout','POST',undefined,204);
  await api('/me','GET',undefined,401);
  await writeFile(stateFile,JSON.stringify({credentials,userId:profile.id,
    expected:worlds.map(({id,version,state})=>({id,version,state}))}),{mode:0o600,flag:'wx'});
  console.log('PASS: certificate-pinned HTTPS, secure registration, one saved café week with three ad lines, and real Python/JavaScript/SQL grading with rejection checks.');
} else {
  const {credentials,userId,expected}=JSON.parse(await readFile(stateFile,'utf8'));
  const profile=await api('/auth/login','POST',credentials);
  assert.equal(profile.id,userId);
  const worlds=await api('/worlds');
  assert.equal(worlds.length,expected.length);
  for(const record of expected) {
    const restored=worlds.find(world=>world.id===record.id);
    assert.ok(restored);
    assert.equal(restored.version,record.version);
    assert.deepEqual(restored.state,record.state);
  }
  if(phase==='restore') {
    console.log('PASS: re-login after API restart recovered all four world versions and states from PostgreSQL.');
  } else {
    const python=worlds.find(world=>world.state.trackId==='python');
    const source='def unique_orders(events):\n    result = []\n    for value in events:\n        if value not in result:\n            result.append(value)\n    return result';
    const unavailable=await action(python,{optionId:'deduplicate',source},503);
    assert.equal(unavailable.code,'GRADER_UNAVAILABLE');
    const uncommitted=await getWorld(python.id);
    assert.equal(uncommitted.version,python.version);
    assert.deepEqual(uncommitted.state,python.state);
    console.log('PASS: loss of the separate grading service fails closed; the attempted turn did not change saved progress.');
  }
}
