import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {createEdgeContext} from '../src/edge-context.mjs';
import {createApi} from '../src/http.mjs';

const header='x-skilltools-client-ip';
const fixture=(address,claim,values)=>({socket:{remoteAddress:address},
  headers:{[header]:claim,'x-forwarded-for':'192.0.2.9'},
  headersDistinct:values!==undefined?{[header]:values}:undefined});
test('client identity accepts one valid address only from an explicitly trusted exact socket peer',()=>{
  const direct=createEdgeContext();
  assert.equal(direct.clientAddress(fixture('172.31.219.2','192.0.2.10')),'172.31.219.2');
  const edge=createEdgeContext({trustedPeer:'172.31.219.2'});
  assert.equal(edge.clientAddress(fixture('172.31.219.3','192.0.2.10')),'172.31.219.3');
  assert.equal(edge.clientAddress(fixture('::ffff:172.31.219.2','192.0.2.10')),'192.0.2.10');
  assert.equal(edge.clientAddress(fixture('172.31.219.2','2001:0db8:0:0::1')),'2001:db8::1');
  for(const claim of ['192.0.2.10, 192.0.2.11','192.0.2.10:2',' 192.0.2.10','wrong']) {
    assert.equal(edge.clientAddress(fixture('172.31.219.2',claim)),'172.31.219.2');
  }
  assert.equal(edge.clientAddress(fixture('172.31.219.2','192.0.2.10',['192.0.2.10','192.0.2.11'])),'172.31.219.2');
  assert.throws(()=>createEdgeContext({trustedPeer:'172.31.219.0/28'}),/literal IP/);
});
test('operator access uses literal loopback socket peer, never forwarding headers',()=>{
  const edge=createEdgeContext({trustedPeer:'172.31.219.2'});
  assert.equal(edge.canOperate(fixture('172.31.219.2','127.0.0.1')),false);
  assert.equal(edge.canOperate(fixture('127.0.0.2',undefined)),false);
  assert.equal(edge.canOperate(fixture('::ffff:127.0.0.1',undefined)),true);
  assert.equal(edge.canOperate(fixture('::1','127.0.0.1')),false);
});
test('readiness checks are bounded and reused; timeout does not multiply outstanding operations',async()=>{
  let runnerCalls=0,release;
  const edge=createEdgeContext({checkDatabase:async()=>true,
    checkRunner:()=>{runnerCalls++;return new Promise(resolve=>{release=resolve;});},
    readyTimeoutMs:20,readyCacheMs:0});
  const [a,b]=await Promise.all([edge.readiness(),edge.readiness()]);
  assert.equal(a,b);
  assert.equal(a.ok,false);
  assert.equal(a.dependencies.database.ok,true);
  assert.equal(release instanceof Function,true);
  assert.equal(runnerCalls,1);
  assert.equal((await edge.readiness()).ok,false);
  assert.equal(runnerCalls,1);
  release(true);
  await new Promise(resolve=>setImmediate(resolve));
});
test('metrics keep fixed labels and count each finished request once',()=>{
  const edge=createEdgeContext();
  const res=new EventEmitter();
  Object.assign(res,{statusCode:403,writableFinished:true});
  edge.observe({url:'/api/v1/auth/reset?private=query-identifier'},res);
  assert.match(edge.metrics(),/skilltools_http_in_flight 1/);
  res.emit('finish');res.emit('close');
  assert.match(edge.metrics(),/skilltools_http_in_flight 0/);
  assert.match(edge.metrics(),/requests_total\{scope="auth",status_class="4xx"\} 1/);
  assert.match(edge.metrics(),/duration_seconds_count\{scope="auth"\} 1/);
  assert.doesNotMatch(edge.metrics(),/private|query-identifier|reset/);
});
test('HTTP diagnostics report dependency readiness only on operator route',async(t)=>{
  const edgeContext=createEdgeContext({checkDatabase:async()=>false});
  const api=createApi({store:{},engine:{},edgeContext});
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  t.after(()=>new Promise(resolve=>api.close(resolve)));
  const base='http://127.0.0.1:'+api.address().port+'/api/v1';
  const liveness=await fetch(base+'/health');
  assert.deepEqual(await liveness.json(),{ok:true});
  const notReady=await fetch(base+'/internal/readiness');
  assert.equal(notReady.status,503);
  assert.equal((await notReady.json()).ok,false);
  const metrics=await fetch(base+'/internal/metrics');
  assert.match(await metrics.text(),/scope="health",status_class="2xx"\} 1/);
  const forwarded=await fetch(base+'/internal/metrics',{headers:{[header]:'127.0.0.1'}});
  assert.equal(forwarded.status,404);
  assert.doesNotMatch(await forwarded.text(),/skilltools_http/);
});
