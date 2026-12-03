import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createAdmin,validateContentGraph} from '../src/admin.mjs';
import {createApi} from '../src/http.mjs';
import {makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const db=process.env.TEST_DATABASE_URL;
const graph={
  entry:'opening',
  nodes:[
    {id:'opening',title:'Начало',next:['recovery','final'],skills:['target']},
    {id:'recovery',title:'Повторная попытка',next:['opening']},
    {id:'final',title:'Итоги',terminal:true},
  ],
  skills:[{id:'audience',title:'Аудитория'},{id:'target',title:'Таргетинг',requires:['audience']}],
};

test('admin validator distinguishes a recovery loop from broken/terminal-less graphs',()=>{
  assert.deepEqual(validateContentGraph(graph),[]);
  assert.match(validateContentGraph({...graph,entry:'unknown'}).join(' '),/Входной узел/);
  const broken=structuredClone(graph);
  broken.nodes[0].next=['recovery','missing'];
  broken.skills[0].requires=['target'];
  const issues=validateContentGraph(broken).join(' ');
  for(const pattern of [/неизвестный узел/,/Недостижимый узел/,/нельзя дойти до финала/,/Циклическая зависимость/]) assert.match(issues,pattern);
  const impossible=structuredClone(graph);
  impossible.nodes[2].next=['opening'];
  assert.match(validateContentGraph(impossible).join(' '),/не должен иметь переходы/);
});

test('admin HTTP + PostgreSQL: least privilege, graph review, concurrency, immutable release and aggregate-only reporting',
  {timeout:20_000,skip:!db&&'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'}, async(t)=>{
  const pool=makePool(db);
  const scope=randomUUID();
  await migrate(pool);
  const server=createApi({store:postgresStore(pool),engine,admin:createAdmin(pool)});
  t.after(async()=>{
    if(server.listening) await new Promise(resolve=>server.close(resolve));
    await pool.query('DELETE FROM skilltools_admin_audit WHERE revision_id IN (SELECT id FROM skilltools_content_revisions WHERE slug=$1)',[scope]);
    await pool.query('DELETE FROM skilltools_content_revisions WHERE slug=$1',[scope]);
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']);
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(method,path,body,cookie,from=origin)=>{
    const headers={};
    if(cookie) headers.cookie=cookie;
    if(method!=='GET') headers.origin=from;
    if(body!==undefined) headers['content-type']='application/json';
    const r=await fetch(origin+'/api/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,payload:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const make=async(role)=>{
    const result=await req('POST','/auth/register',{email:scope+role+'@example.com',password:'a good test password',role:'administrator'});
    assert.equal(result.status,201);
    if(role!=='user') await pool.query('UPDATE skilltools_users SET role=$2 WHERE id=$1',[result.payload.id,role]);
    return result.cookie;
  };
  const user=await make('user'), editor=await make('content_editor'), reviewer=await make('reviewer'),
    support=await make('support'), administrator=await make('administrator');
  const path='/admin/content';
  const create={slug:scope,title:'Учебный сценарий',graph};
  assert.equal((await req('GET','/admin/me')).status,401);
  assert.equal((await req('GET','/admin/me',undefined,user)).status,403);
  assert.equal((await req('GET',path,undefined,support)).status,403);
  assert.equal((await req('POST',path,create,reviewer)).status,403);
  assert.equal((await req('POST',path,create,editor,'https://different.invalid')).status,403);
  assert.equal((await req('GET','/admin/me',undefined,editor)).payload.role,'content_editor');
  assert.equal((await req('POST',path,{...create,graph:{...graph,entry:'missing'}},editor)).status,400);
  const first=await req('POST',path,create,editor);
  assert.equal(first.status,201,JSON.stringify(first.payload));
  assert.equal(first.payload.revision,1);
  assert.equal(first.payload.version,0);
  const target=path+'/'+first.payload.id;
  const patch=()=>req('PATCH',target,{title:'Исправленный сценарий',graph,expectedVersion:0},editor);
  const changes=await Promise.all([patch(),patch()]);
  assert.deepEqual(changes.map(r=>r.status).sort(),[200,409]);
  const actions=(name,v,cookie)=>req('POST',target+'/'+name,{expectedVersion:v},cookie);
  assert.equal((await actions('submit',1,editor)).payload.status,'submitted');
  assert.equal((await actions('publish',2,administrator)).status,409);
  assert.equal((await actions('approve',2,editor)).status,403);
  assert.equal((await actions('reject',2,reviewer)).payload.status,'draft');
  assert.equal((await actions('submit',3,editor)).payload.status,'submitted');
  assert.equal((await actions('approve',4,reviewer)).payload.status,'approved');
  assert.equal((await actions('publish',5,administrator)).payload.status,'published');
  assert.equal((await req('PATCH',target,{title:'Новые данные',graph,expectedVersion:6},administrator)).status,409);
  await assert.rejects(pool.query('UPDATE skilltools_content_revisions SET title=$2 WHERE id=$1',[first.payload.id,'Не изменять']),/immutable/);
  const second=await req('POST',path,create,administrator);
  assert.equal(second.payload.revision,2);
  assert.equal((await req('POST',path+'/'+second.payload.id+'/submit',{expectedVersion:0},administrator)).status,200);
  assert.equal((await req('POST',path+'/'+second.payload.id+'/approve',{expectedVersion:1},administrator)).status,403);
  assert.equal((await req('POST',path+'/'+second.payload.id+'/approve',{expectedVersion:1},reviewer)).status,200);
  const nextPublication=()=>req('POST',path+'/'+second.payload.id+'/publish',{expectedVersion:2},administrator);
  assert.equal((await nextPublication()).status,409);
  assert.equal((await actions('archive',6,administrator)).payload.status,'archived');
  await assert.rejects(pool.query('UPDATE skilltools_content_revisions SET title=$2 WHERE id=$1',[first.payload.id,'Не изменять']),/immutable/);
  assert.equal((await nextPublication()).payload.status,'published');
  const day=await req('GET','/admin/analytics',undefined,support);
  assert.equal(day.status,200);
  assert.equal(day.payload.days,30);
  assert.ok(day.payload.registrations>=5);
  assert.ok([day.payload.dau,day.payload.wau,day.payload.mau].every(Number.isInteger));
  assert.deepEqual(day.payload.retention.map(x=>x.day),[1,7,30]);
  assert.equal((await req('GET','/admin/audit',undefined,support)).status,403);
  const audit=await req('GET','/admin/audit',undefined,administrator);
  assert.equal(audit.status,200);
  assert.equal(audit.payload.items.filter(x=>x.revisionId===first.payload.id).length,8);
  assert.doesNotMatch(JSON.stringify(audit.payload),/email|password|token|graph|example\.com/);
});
