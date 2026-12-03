import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApi } from '../src/http.mjs';
import { makePool, migrate, postgresStore } from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const db = process.env.TEST_DATABASE_URL;
const suite = (label, run) => test(label, { timeout: 15_000, skip: !db && 'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL' }, run);

suite('HTTP + PostgreSQL: auth, isolation, atomic progression, replay, relogin', async (t) => {
  const pool = makePool(db);
  const scope = randomUUID();
  await migrate(pool);
  await migrate(pool);
  let server = createApi({ store: postgresStore(pool), engine });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1', [scope + '%']).catch(() => {});
    await pool.end();
  });
  async function start() {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  }
  let origin = await start();
  async function req(path, data, { cookie, from = origin } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    const init = { headers };
    if (data !== undefined) {
      init.method = 'POST';
      headers.origin = from;
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(data);
    }
    const response = await fetch(origin + '/api/v1' + path, init);
    const payload = response.status === 204 ? undefined : await response.json();
    return { status: response.status, cookie: response.headers.get('set-cookie'), payload };
  }

  const account = { email: scope + 'alpha@example.com', password: 'proper test password' };
  const attacker = { email: scope + 'beta@example.com', password: 'another test password' };
  assert.equal((await req('/me')).status, 401);
  assert.equal((await req('/auth/register', account, { from: 'https://other.invalid' })).status, 403);
  const registered = await req('/auth/register', account);
  assert.equal(registered.status, 201);
  assert.match(registered.cookie, /; HttpOnly; SameSite=Strict; Max-Age=604800$/);
  assert.equal(registered.payload.email, account.email);
  assert.deepEqual(Object.keys(registered.payload).sort(), ['email', 'id']);
  assert.equal((await req('/auth/register', account)).status, 409);
  assert.equal((await req('/auth/login', { ...account, password: 'a wrong password' })).status, 401);
  const cookie = registered.cookie.split(';')[0];
  const authenticated = { cookie };
  const publicSession = await req('/me', undefined, authenticated);
  assert.deepEqual(publicSession.payload, {...registered.payload,emailVerified:false,verificationRequired:false});
  assert.deepEqual((await req('/worlds', undefined, authenticated)).payload, []);
  const world = await req('/worlds', { profile: { name: 'Лиса', avatar: 'hero1' } }, authenticated);
  assert.equal(world.status, 201);
  assert.equal(world.payload.profile.name, 'Лиса');
  assert.equal(world.payload.version, 0);
  assert.equal(world.payload.state.week, 0);
  const id = world.payload.id;
  const path = '/worlds/' + id;
  const second = await req('/auth/register', attacker);
  const attackerCookie = { cookie: second.cookie.split(';')[0] };
  assert.equal((await req(path, undefined, attackerCookie)).status, 404);
  const action = { decision: { audience: 'students', channel: 'local', offer: 'combo', budget: 1000, retention: 'none', strategy: 'balanced' }, expectedVersion: 0, idempotencyKey: randomUUID() };
  assert.equal((await req(path + '/advance', action, attackerCookie)).status, 404);
  assert.equal((await req(path + '/advance', { ...action, decision: { ...action.decision, budget: 50001 } }, authenticated)).status, 400);
  const otherAction = { ...action, idempotencyKey: randomUUID() };
  const racing = await Promise.all([action, otherAction].map(a => req(path + '/advance', a, authenticated)));
  assert.deepEqual(racing.map(r => r.status).sort(), [200, 409]);
  const winner = racing.findIndex(r => r.status === 200);
  const wonAction = [action, otherAction][winner];
  const result = racing[winner].payload;
  assert.equal(result.version, 1);
  assert.deepEqual(result.state, JSON.parse(JSON.stringify(engine.advanceWorld(engine.initialWorld(), action.decision))));
  assert.equal(result.state.week, 1);
  assert.notEqual(result.state.visitors, world.payload.state.visitors);
  assert.ok(result.state.history[0].title);
  assert.deepEqual((await req(path + '/advance', wonAction, authenticated)).payload, result);
  const reused = await req(path + '/advance', { ...wonAction, decision: { ...wonAction.decision, budget: 1 } }, authenticated);
  assert.equal(reused.payload.code, 'KEY_REUSED');
  assert.deepEqual((await req(path, undefined, authenticated)).payload, result);
  assert.equal((await req('/auth/logout', {}, authenticated)).status, 204);
  assert.equal((await req('/me', undefined, authenticated)).status, 401);

  // Recreate the server to prove progress is in the DB, not in the process/session.
  await new Promise(resolve => server.close(resolve));
  server = createApi({ store: postgresStore(pool), engine });
  origin = await start();
  const login = await req('/auth/login', account);
  assert.equal(login.status, 200);
  const worlds = await req('/worlds', undefined, { cookie: login.cookie.split(';')[0] });
  assert.deepEqual(worlds.payload, [result]);
  let current = result;
  const relogin = { cookie: login.cookie.split(';')[0] };
  while (current.state.week < 6) {
    const next = await req(path + '/advance', { ...action, expectedVersion: current.version, idempotencyKey: randomUUID() }, relogin);
    assert.equal(next.status, 200);
    current = next.payload;
  }
  assert.equal(current.state.status, 'won');
  assert.equal(current.version, 6);
  assert.deepEqual((await req(path + '/state', undefined, relogin)).payload, current);
});

suite('HTTP + PostgreSQL: independent technical worlds, grade-before-commit, private submissions', async (t) => {
  const pool = makePool(db);
  const scope = randomUUID();
  await migrate(pool);
  const graders = [];
  class GraderUnavailable extends Error {}
  const gate = { entered:null, unlock:null };
  const server = createApi({ store: postgresStore(pool), engine, gradeTech: async (track,chapter,source) => {
    graders.push({ track,chapter,source });
    if (source === 'unavailable') throw new GraderUnavailable();
    if (source === 'delayed-good') {
      gate.entered();
      await new Promise(resolve => { gate.unlock = resolve; });
    }
    const passed = source.endsWith('-good') && source !== 'not-good';
    if (source === 'echo-bad') return {passed:false,message:'Не показывай ' + source,preview:{echo:source}};
    return { passed, message: passed ? 'Проверка пройдена.' : 'Проверь граничные случаи.', preview:{sample:12} };
  } });
  t.after(async () => {
    gate.unlock?.();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1', [scope + '%']).catch(() => {});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const req = async (path, data, cookie) => {
    const headers = cookie ? {cookie} : {};
    const response = await fetch(origin + '/api/v1' + path, data === undefined ? {headers} : {
      method:'POST', headers:{...headers,origin,'content-type':'application/json'},body:JSON.stringify(data)
    });
    return {status:response.status, data:response.status === 204 ? undefined : await response.json(),
      cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const user = {email:scope+'@example.com',password:'technical test password'};
  const {cookie} = await req('/auth/register',user);
  const {cookie:secondCookie} = await req('/auth/register',{...user,email:scope+'two@example.com'});
  const worlds = {};
  for (const [trackId,campaign] of Object.entries({marketing:'cafe',python:'startup',javascript:'web-studio',sql:'analytics'})) {
    const created = await req('/worlds',{trackId,profile:{name:'Мастер',profession:trackId,campaign}},cookie);
    assert.equal(created.status,201);
    assert.equal(created.data.profile.campaign,campaign);
    assert.equal(created.data.version,0);
    if (trackId !== 'marketing') assert.equal(created.data.state.trackId,trackId);
    worlds[trackId] = created.data;
  }
  assert.equal((await req('/worlds',{trackId:'python',profile:{campaign:'cafe'}},cookie)).status,400);
  const pyUrl = '/worlds/' + worlds.python.id;
  const payload = (decision, expectedVersion = 0) => ({decision,expectedVersion,idempotencyKey:randomUUID()});
  const advance = (url, decision, version) => req(url + '/advance', payload(decision,version),cookie);
  assert.equal((await req(pyUrl + '/advance',payload({optionId:'guard',source:'hidden-good'}),secondCookie)).status,404);
  assert.equal((await advance(pyUrl,{optionId:'guard',passed:true})).status,400);
  assert.equal((await advance(pyUrl,{optionId:'guard'})).status,400);
  assert.equal((await advance(pyUrl,{optionId:'fake',source:'option-good'})).status,400);
  assert.equal((await advance(pyUrl,{optionId:'guard',source:'ы'.repeat(2001)})).status,400);
  assert.deepEqual(graders,[]);
  assert.equal((await advance(pyUrl,{optionId:'guard',source:'unavailable'})).status,503);
  const echoed = await advance(pyUrl,{optionId:'guard',source:'echo-bad'});
  assert.equal(echoed.status,422);
  assert.doesNotMatch(JSON.stringify(echoed), /echo-bad/);
  const failed = await advance(pyUrl,{optionId:'guard',source:'not-good'});
  assert.equal(failed.status,422);
  assert.equal(failed.data.code,'TASK_NOT_PASSED');
  assert.equal(failed.data.grade.passed,false);
  assert.deepEqual((await req(pyUrl,undefined,cookie)).data,worlds.python);

  const first = payload({optionId:'guard',source:'submission-good'});
  const outcome = await req(pyUrl+'/advance',first,cookie);
  assert.equal(outcome.status,200);
  assert.equal(outcome.data.state.period,1);
  assert.equal(outcome.data.state.history[0].grade.passed,true);
  assert.doesNotMatch(JSON.stringify(outcome), /submission-good/);
  const gradeCount = graders.length;
  assert.deepEqual((await req(pyUrl+'/advance',first,cookie)).data,outcome.data);
  assert.equal((await req(pyUrl+'/advance',{...first,decision:{...first.decision,source:'different-good'}},cookie)).data.code,'KEY_REUSED');
  assert.equal(graders.length,gradeCount,'neither an exact replay nor a key conflict grades twice');
  assert.deepEqual(graders.at(-1),{track:'python',chapter:'totals',source:'submission-good'});
  const {rows:[ledger]} = await pool.query('SELECT input FROM skilltools_decisions WHERE world_id=$1',[worlds.python.id]);
  assert.match(ledger.input.sourceHash,/^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(ledger.input,'source'),false);

  // The pending verifier does not lock the row; another valid turn commits, then
  // the slow handler rejects the stale write under the same CAS as marketing.
  const entered = new Promise(resolve => { gate.entered = resolve; });
  const slow = advance(pyUrl,{optionId:'deduplicate',source:'delayed-good'},1);
  await Promise.race([entered, slow.then(result => { throw new Error('Slow grader did not start: ' + result.status); })]);
  const fast = await advance(pyUrl,{optionId:'batch',source:'quick-good'},1);
  assert.equal(fast.status,200);
  gate.unlock();
  assert.equal((await slow).status,409);

  const jsUrl = '/worlds/' + worlds.javascript.id;
  const sqlUrl = '/worlds/' + worlds.sql.id;
  assert.equal((await advance(jsUrl,{optionId:'responsive',source:'html-good'})).status,200);
  for (const [version,optionId] of ['paid','group','margin'].entries())
    assert.equal((await advance(sqlUrl,{optionId,source:'query-good'},version)).status,200);
  const before = graders.length;
  assert.equal((await advance(sqlUrl,{optionId:'cohorts',source:'skipped-good'},3)).status,400);
  assert.equal((await advance(sqlUrl,{optionId:'cohorts'},3)).status,200);
  const finalSql = await advance(sqlUrl,{optionId:'p2'},4);
  assert.equal(finalSql.status,200);
  assert.equal(finalSql.data.state.status,'complete');
  assert.equal(graders.length,before,'non-code chapters never invoke the grader');

  const nextSession = await req('/auth/login',user);
  assert.equal(nextSession.status,200);
  const {data:all} = await req('/worlds',undefined,nextSession.cookie);
  const versions = Object.fromEntries(all.map(world => [world.profile.profession,world.version]));
  assert.deepEqual(versions,{marketing:0,python:2,javascript:1,sql:5});
});

suite('HTTP + PostgreSQL: export, revoke sessions, rotate password and delete only your account', async (t) => {
  const pool = makePool(db);
  const scope = randomUUID();
  await migrate(pool);
  const server = createApi({store:postgresStore(pool),engine});
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(() => {});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const req = async (method,path,{body,cookie,from=origin}={}) => {
    const headers = cookie ? {cookie} : {};
    if (method !== 'GET') headers.origin = from;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(origin + '/api/v1' + path,{
      method,headers,body:body === undefined ? undefined : JSON.stringify(body)
    });
    const data = response.status === 204 ? undefined : await response.json();
    return {status:response.status,data,setCookie:response.headers.get('set-cookie'),
      cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const alice = {email:scope+'-alice@example.com',password:'alice old password'};
  const bob = {email:scope+'-bob@example.com',password:'bob current password'};
  const registeredAlice = await req('POST','/auth/register',{body:alice});
  const registeredBob = await req('POST','/auth/register',{body:bob});
  const main = {cookie:registeredAlice.cookie};
  const other = {cookie:registeredBob.cookie};
  const oldAliceCookie = (await req('POST','/auth/login',{body:alice})).cookie;
  const aliceWorld = await req('POST','/worlds',{...main,body:{profile:{name:'Алиса'}}});
  const bobWorld = await req('POST','/worlds',{...other,body:{profile:{name:'Боб'}}});
  assert.equal(aliceWorld.status,201);
  assert.equal(bobWorld.status,201);

  const sessions = (await req('GET','/auth/sessions',main)).data;
  assert.equal(sessions.length,2);
  assert.equal(sessions.filter(s => s.current).length,1);
  assert.deepEqual(Object.keys(sessions[0]).sort(),['createdAt','current','expiresAt','id']);
  const revokeId = sessions.find(s => !s.current).id;
  assert.equal((await req('DELETE','/auth/sessions/'+revokeId,other)).status,404);
  assert.equal((await req('DELETE','/auth/sessions/'+revokeId,{...main,from:'https://foreign.example'})).status,403);
  assert.equal((await req('DELETE','/auth/sessions/'+revokeId,main)).status,204);
  assert.equal((await req('GET','/me',{cookie:oldAliceCookie})).status,401);

  const exported = await req('POST','/me/export',main);
  assert.equal(exported.status,200);
  assert.deepEqual(Object.keys(exported.data.profile).sort(),['createdAt','email','id']);
  assert.deepEqual(exported.data.worlds.map(w=>w.id),[aliceWorld.data.id]);
  assert.doesNotMatch(JSON.stringify(exported), /token_hash|password_hash|argon2|Боб/);

  const anotherAliceCookie = (await req('POST','/auth/login',{body:alice})).cookie;
  const change = { currentPassword:alice.password,newPassword:'alice new password' };
  const denied = await req('POST','/auth/change-password',{...main,body:{...change,currentPassword:'not alice password'}});
  assert.equal(denied.data.code,'BAD_CURRENT_PASSWORD');
  const changed = await req('POST','/auth/change-password',{...main,body:change});
  assert.equal(changed.status,204);
  assert.notEqual(changed.cookie,main.cookie);
  assert.equal((await req('GET','/me',main)).status,401);
  assert.equal((await req('GET','/me',{cookie:anotherAliceCookie})).status,401);
  assert.equal((await req('POST','/auth/login',{body:alice})).status,401);

  const active = {cookie:changed.cookie};
  assert.equal((await req('GET','/me',active)).status,200);
  const aliceAfterRotation = (await req('GET','/auth/sessions',active)).data;
  assert.equal(aliceAfterRotation.length,1);
  assert.equal(aliceAfterRotation[0].current,true);
  const removed = await req('DELETE','/auth/sessions/'+aliceAfterRotation[0].id,active);
  assert.equal(removed.status,204);
  assert.match(removed.setCookie,/Max-Age=0/);
  const relogin = await req('POST','/auth/login',{body:{...alice,password:change.newPassword}});
  assert.equal(relogin.status,200);
  const deleteCreds = {cookie:relogin.cookie,body:{currentPassword:change.newPassword}};
  assert.equal((await req('DELETE','/me',{...deleteCreds,from:'https://foreign.example'})).status,403);
  assert.equal((await req('DELETE','/me',{...deleteCreds,body:{currentPassword:alice.password}})).status,401);
  const deleted = await req('DELETE','/me',deleteCreds);
  assert.equal(deleted.status,204);
  assert.match(deleted.setCookie,/Max-Age=0/);
  assert.equal((await req('GET','/me',{cookie:relogin.cookie})).status,401);
  assert.equal((await req('GET','/me',other)).status,200);
  const aliceId = registeredAlice.data.id;
  assert.equal((await pool.query('SELECT id FROM skilltools_worlds WHERE user_id=$1',[aliceId])).rowCount,0);
  assert.equal((await pool.query('SELECT id FROM skilltools_sessions WHERE user_id=$1',[aliceId])).rowCount,0);
  assert.equal((await pool.query('SELECT id FROM skilltools_users WHERE id=$1',[aliceId])).rowCount,0);
  assert.equal((await req('GET','/worlds',other)).data[0].id,bobWorld.data.id);
});
