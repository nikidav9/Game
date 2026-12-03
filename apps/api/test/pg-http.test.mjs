import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApi } from '../src/http.mjs';
import { makePool, migrate, postgresStore } from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const db = process.env.TEST_DATABASE_URL;
const suite = (label, run) => test(label, { skip: !db && 'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL' }, run);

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
  assert.deepEqual(publicSession.payload, registered.payload);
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
