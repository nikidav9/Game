/** Full integration, disposable local API and DB only. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {specialtyWorlds} from '../content/specialty-worlds.mjs';
const origin=process.env.SKILLTOOLS_TEST_API;
if(!origin||!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw new Error('Set SKILLTOOLS_TEST_API to a disposable local API');
const password='SkillTools e2e new worlds 2026';
const email=`specialty-${randomUUID()}@example.test`;
let cookie='';
async function req(path,method='GET',body,expected=200,session=cookie){
  const res=await fetch(origin+'/api/v1'+path,{method,headers:{Origin:origin,Cookie:session,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  const headers=res.headers.getSetCookie();
  const data=res.status===204?null:await res.json();
  assert.equal(res.status,expected,method+' '+path+' '+JSON.stringify(data));
  return {data,cookie:headers[0]?.split(';')[0]??''};
}
cookie=(await req('/auth/register','POST',{email,password},201)).cookie;
const outsider=(await req('/auth/register','POST',{email:`outside-${randomUUID()}@example.test`,password},201,'')).cookie;
const jobs=(await req('/virtual-jobs')).data;
const worlds=[];
let chapters=0;
for(const [trackId,track] of Object.entries(specialtyWorlds)){
  assert.ok(jobs.some(j=>j.id===trackId&&j.professionId===trackId&&j.available&&j.educational));
  let w=(await req('/worlds','POST',{trackId,profile:{name:'Тестовый герой',profession:trackId,campaign:trackId}},201)).data;
  assert.equal(w.state.trackId,trackId);
  assert.equal(w.version,0);
  await req('/worlds/'+w.id,'GET',undefined,404,outsider);
  await req('/worlds/'+w.id+'/advance','POST',{expectedVersion:0,idempotencyKey:randomUUID(),decision:{optionId:'not-a-choice'}},400);
  await req('/worlds/'+w.id+'/advance','POST',{expectedVersion:0,idempotencyKey:randomUUID(),decision:{optionId:track.chapters[0].choices[0].id,source:'not applicable'}},400);
  const initial=w.state.metrics;
  for(const [index,c] of track.chapters.entries()){
    const request={expectedVersion:w.version,idempotencyKey:randomUUID(),decision:{optionId:c.choices[0].id}};
    if(index===0){
      const first=await req('/worlds/'+w.id+'/advance','POST',request);
      const replay=await req('/worlds/'+w.id+'/advance','POST',request);
      assert.deepEqual(first.data,replay.data);
      w=first.data;
    }else w=(await req('/worlds/'+w.id+'/advance','POST',request)).data;
    assert.equal(w.state.period,index+1);
    assert.ok(Object.values(w.state.metrics).every(v=>typeof v!=='number'||Number.isFinite(v)));
  }
  assert.notDeepEqual(w.state.metrics,initial);
  assert.equal(w.state.status,'complete');assert.equal(w.version,track.chapters.length);
  console.log('PASS',trackId,track.chapters.length+' specialty chapters');
  worlds.push(w.id);chapters+=track.chapters.length;
}
await req('/auth/logout','POST',undefined,204);
cookie=(await req('/auth/login','POST',{email,password},200,'')).cookie;
const saved=(await req('/worlds')).data;
assert.equal(saved.length,worlds.length);
for(const id of worlds) assert.equal(saved.find(w=>w.id===id).state.status,'complete');
console.log('PASS',chapters,'specialty chapters and all five independent worlds restored');
