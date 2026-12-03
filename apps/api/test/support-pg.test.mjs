import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createApi} from '../src/http.mjs';
import {createSupport} from '../src/support.mjs';
import {makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const db=process.env.TEST_DATABASE_URL;
test('HTTP + PostgreSQL: private support, role isolation, bounded text, idempotency, notifications, export and deletion',{
  timeout:15_000,skip:!db&&'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'
},async t=>{
  const pool=makePool(db);
  const scope=randomUUID();
  await migrate(pool);
  const store=postgresStore(pool);
  const server=createApi({store,engine,support:createSupport(pool)});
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
  const password='support fixture password';
  const register=async(label)=>req('POST','/auth/register',{input:{email:scope+'-'+label+'@example.com',password}});
  const learner=await register('learner'), peer=await register('peer'), staff=await register('staff'), admin=await register('administrator');
  const user={cookie:learner.cookie}, stranger={cookie:peer.cookie}, operator={cookie:staff.cookie}, overseer={cookie:admin.cookie};
  await pool.query("UPDATE skilltools_users SET role='support' WHERE id=$1",[staff.data.id]);
  await pool.query("UPDATE skilltools_users SET role='administrator' WHERE id=$1",[admin.data.id]);
  // Ensure the staff inbox is never an empty/private fixture collection, even
  // when this file runs alone. Concurrent suites can add further foreign rows.
  await pool.query(`INSERT INTO skilltools_support_cases(id,owner_id,subject,status)
    VALUES(gen_random_uuid(),$1,'Independent resolved fixture','resolved')`,[admin.data.id]);

  // Staff sees a shared queue. Other API files use the same test database and
  // can create or resolve their own cases while this test is running.
  async function walkInbox(status,visit) {
    const cursors=new Set();
    let cursor;
    for(let pageNumber=1;pageNumber<=100;pageNumber++) {
      const params=new URLSearchParams({status});
      if(cursor)params.set('cursor',cursor);
      const page=await req('GET','/support/inbox?'+params,operator);
      assert.equal(page.status,200);
      assert.ok(page.data.cases.length<=50);
      assert.ok(page.data.cases.every(row=>row.status===status));
      if(visit(page.data,pageNumber)||page.data.nextCursor===null)return;
      cursor=page.data.nextCursor;
      assert.match(cursor,/^[a-zA-Z0-9_-]+$/);
      assert.ok(!cursors.has(cursor),'inbox cursor advances');
      cursors.add(cursor);
    }
    assert.fail('inbox exceeded the test pagination bound');
  }
  assert.equal((await req('GET','/support/cases')).status,401);
  assert.equal((await req('GET','/support/inbox',user)).status,403);
  assert.equal((await req('POST','/support/cases',{...user,from:'https://foreign.example',input:{subject:'Нельзя',message:'Запрос'}})).status,403);
  assert.equal((await req('POST','/support/cases',{...user,input:{subject:'т'.repeat(121),message:'Запрос'}})).status,400);
  assert.equal((await req('POST','/support/cases',{...user,input:{subject:'Заявка',message:'🙂'.repeat(2001)}})).status,400);
  const request={subject:'  Мой\nмир  ',message:'Проверка\r\n\u202e<b>текст</b>',idempotencyKey:randomUUID()};
  const racing=await Promise.all([req('POST','/support/cases',{...user,input:request}),req('POST','/support/cases',{...user,input:request})]);
  assert.deepEqual(racing.map(r=>r.status),[201,201]);
  const ticket=racing[0].data;
  assert.equal(racing[1].data.id,ticket.id);
  assert.equal(ticket.subject,'Мой мир');
  assert.equal(ticket.messages[0].body,'Проверка\n<b>текст</b>');
  assert.equal(ticket.messages[0].actor,'player');
  assert.equal(Object.hasOwn(ticket,'ownerId'),false);
  assert.equal(Object.hasOwn(ticket.messages[0],'actorId'),false);
  assert.equal((await req('POST','/support/cases',{...user,input:{...request,message:'Другой'}})).status,409);
  assert.equal((await req('GET','/support/cases',user)).data.cases.length,1);
  assert.equal((await req('GET','/support/cases',stranger)).data.cases.length,0);
  const own='/support/cases/'+ticket.id;
  const inbox='/support/inbox/'+ticket.id;
  assert.equal((await req('GET',own,stranger)).status,404);
  assert.equal((await req('POST',own+'/replies',{...stranger,input:{message:'Чужое'}})).status,404);
  assert.equal((await req('GET',own,operator)).status,404);
  assert.equal((await req('GET',inbox,user)).status,403);
  await walkInbox('resolved',({cases})=>{assert.ok(!cases.some(row=>row.id===ticket.id));});
  assert.deepEqual((await req('GET',inbox,overseer)).data.ownerId,learner.data.id);
  const detail=(await req('GET',inbox,operator)).data;
  assert.equal(detail.messages[0].actorId,learner.data.id);
  assert.equal(detail.messages[0].actorRole,'player');
  assert.doesNotMatch(JSON.stringify(detail),/email|password|token_hash|@example\.com/);

  assert.deepEqual((await req('GET','/notifications/preferences',user)).data,{support:true});
  const reply={message:'Поможем. Уточни главу.',idempotencyKey:randomUUID()};
  const answer=await req('POST',inbox+'/replies',{...operator,input:reply});
  assert.equal(answer.status,200);
  assert.equal(answer.data.status,'waiting_user');
  assert.equal(answer.data.messages[1].actorRole,'support');
  assert.equal(answer.data.messages[1].actorId,staff.data.id);
  assert.equal((await req('POST',inbox+'/replies',{...operator,input:reply})).data.messages.length,2);
  assert.equal((await req('GET',own,user)).data.messages[1].actor,'support');
  assert.equal(Object.hasOwn((await req('GET',own,user)).data.messages[1],'actorRole'),false);
  const notice=(await req('GET','/notifications',user)).data;
  assert.equal(notice.unreadCount,1);
  const first=notice.notifications[0];
  assert.equal(first.type,'support-replied');
  assert.equal(first.caseId,ticket.id);
  assert.equal((await req('POST','/notifications/'+first.id+'/read',stranger)).status,404);
  assert.equal((await req('POST','/notifications/'+first.id+'/read',user)).status,204);
  assert.equal((await req('GET','/notifications',user)).data.unreadCount,0);

  const status=await req('PATCH',inbox+'/status',{...overseer,input:{status:'resolved',idempotencyKey:randomUUID()}});
  assert.equal(status.data.status,'resolved');
  let resolved;
  await walkInbox('resolved',({cases})=>{
    resolved=cases.find(row=>row.id===ticket.id);
    return Boolean(resolved);
  });
  assert.equal(resolved?.ownerId,learner.data.id);
  assert.equal(resolved?.status,'resolved');
  const next=(await req('GET','/notifications',user)).data;
  assert.equal(next.notifications.length,1);
  assert.equal(next.unreadCount,1);
  assert.notEqual(next.notifications[0].id,first.id);
  assert.equal((await req('POST','/notifications/'+first.id+'/read',user)).status,404);
  assert.equal((await req('POST','/notifications/read-all',user)).status,204);
  assert.equal((await req('PATCH','/notifications/preferences',{...user,from:'https://foreign.example',input:{support:false}})).status,403);
  assert.deepEqual((await req('PATCH','/notifications/preferences',{...user,input:{support:false}})).data,{support:false});
  assert.equal((await req('POST',own+'/replies',{...user,input:{message:'Открой снова'}})).data.status,'open');
  assert.equal((await req('POST',inbox+'/replies',{...operator,input:{message:'Проверяем снова'}})).data.status,'waiting_user');
  const optedOut=(await req('GET','/notifications',user)).data;
  assert.equal(optedOut.unreadCount,0);
  assert.equal(optedOut.notifications[0].id,next.notifications[0].id);

  const exported=await req('POST','/me/export',user);
  assert.equal(exported.status,200);
  assert.equal(exported.data.supportCases.length,1);
  assert.equal(exported.data.supportCases[0].messages.length,4);
  assert.deepEqual(exported.data.notificationPreferences,{support:false});
  assert.equal(exported.data.notifications.length,1);
  assert.doesNotMatch(JSON.stringify(exported.data.supportCases),/ownerId|actorId|actorRole/);
  assert.equal((await req('POST','/me/export',stranger)).data.supportCases.length,0);
  const deleted=await req('DELETE','/me',{...user,input:{currentPassword:password}});
  assert.equal(deleted.status,204);
  assert.equal((await req('GET',inbox,operator)).status,404);
  assert.equal((await pool.query('SELECT 1 FROM skilltools_support_messages WHERE case_id=$1',[ticket.id])).rowCount,0);
  assert.equal((await pool.query('SELECT 1 FROM skilltools_support_commands WHERE case_id=$1',[ticket.id])).rowCount,0);
  assert.equal((await pool.query('SELECT 1 FROM skilltools_notifications WHERE user_id=$1',[learner.data.id])).rowCount,0);
  assert.equal((await pool.query('SELECT 1 FROM skilltools_notification_preferences WHERE user_id=$1',[learner.data.id])).rowCount,0);
  assert.equal((await req('GET','/me',stranger)).status,200);

  // The canned queue exceeds a single staff page. Composite order and cursor retain every row.
  await pool.query(`INSERT INTO skilltools_support_cases(id,owner_id,subject,updated_at)
    SELECT gen_random_uuid(),$1,'Independent open fixture',date_trunc('second',now()) FROM generate_series(1,4)`,[admin.data.id]);
  const {rows:fixtures}=await pool.query(`INSERT INTO skilltools_support_cases(id,owner_id,subject,updated_at)
    SELECT gen_random_uuid(),$1,'Pagination fixture',date_trunc('second',now()) FROM generate_series(1,53)
    RETURNING id`,[peer.data.id]);
  const fixtureIds=new Set(fixtures.map(row=>row.id));
  const observed=new Set();
  let finalPage;
  await walkInbox('open',(page,pageNumber)=>{
    if(pageNumber===1) {
      assert.equal(page.cases.length,50);
      assert.match(page.nextCursor,/^[a-zA-Z0-9_-]+$/);
    }
    for(const row of page.cases) {
      if(!fixtureIds.has(row.id))continue;
      assert.equal(row.ownerId,peer.data.id);
      assert.ok(!observed.has(row.id),'fixture case cannot repeat across pages');
      observed.add(row.id);
    }
    finalPage=pageNumber;
    return observed.size===fixtureIds.size;
  });
  assert.ok(finalPage>=2);
  assert.equal(fixtureIds.size,53);
  assert.deepEqual([...observed],fixtures.map(row=>row.id).sort().reverse());
  await pool.query("UPDATE skilltools_users SET role='user' WHERE id=$1",[staff.data.id]);
  assert.equal((await req('GET','/support/inbox',operator)).status,403);
});
