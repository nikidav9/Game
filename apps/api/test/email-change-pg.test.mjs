import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApi } from '../src/http.mjs';
import { createEmailActions } from '../src/email-actions.mjs';
import { makePool,migrate,postgresStore } from '../src/store.mjs';
import { tokenHash } from '../src/password.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const db=process.env.TEST_DATABASE_URL;
test('HTTP + PostgreSQL: authenticated email change confirms new mailbox, revokes sessions and keeps identity unchanged', {
  timeout:15_000,skip:!db && 'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'
},async t=>{
  const pool=makePool(db);
  const scope=randomUUID();
  await migrate(pool);
  const store=postgresStore(pool);
  const mails=[];
  const base='https://skilltools.example';
  const emailActions=createEmailActions({store,origin:base,send:async message=>{mails.push(message);}});
  const server=createApi({store,engine,emailActions});
  t.after(async()=>{
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    await emailActions.idle();
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(path,input,session,from=origin)=>{
    const headers=session?{cookie:session}:{};
    if(input!==undefined)Object.assign(headers,{origin:from,'content-type':'application/json'});
    const response=await fetch(origin+'/api/v1'+path,{method:input===undefined?'GET':'POST',headers,
      body:input===undefined?undefined:JSON.stringify(input)});
    return {status:response.status,data:response.status===204?undefined:await response.json(),
      cookie:response.headers.get('set-cookie')?.split(';')[0],setCookie:response.headers.get('set-cookie')};
  };
  function extract(to,purpose) {
    const matches=mails
      .filter(message=>message.to===to)
      .map(message=>new URL(message.text.split('\n').find(line=>line.startsWith(base))))
      .filter(link=>new URLSearchParams(link.hash.slice(1)).get('auth')===purpose);
    assert.ok(matches.length,'mail arrived for test '+purpose);
    const link=matches.at(-1);
    assert.equal(link.origin,base);
    assert.equal(link.search,'');
    return new URLSearchParams(link.hash.slice(1)).get('token');
  }
  const old=scope+'-old@example.com';
  const proposed=scope+'-fresh@example.com';
  const peer=scope+'-peer@example.com';
  const password='original synthetic password';
  const alice=await req('/auth/register',{email:old,password});
  const bob=await req('/auth/register',{email:peer,password});
  const extra=await req('/auth/login',{email:old,password});
  const world=await req('/worlds',{},alice.cookie);
  assert.equal(world.status,201);
  const provider='google';
  await pool.query('INSERT INTO skilltools_oauth_identities(provider,subject,user_id) VALUES($1,$2,$3)',[provider,scope,alice.data.id]);
  assert.equal((await req('/auth/change-email',{newEmail:proposed,currentPassword:password},undefined)).status,401);
  assert.equal((await req('/auth/change-email',{newEmail:proposed,currentPassword:password},alice.cookie,'https://foreign.example')).status,403);
  const wrong=await req('/auth/change-email',{newEmail:proposed,currentPassword:'incorrect fixture password'},alice.cookie);
  assert.equal(wrong.data.code,'BAD_CURRENT_PASSWORD');
  const occupied=await req('/auth/change-email',{newEmail:peer,currentPassword:password},alice.cookie);
  assert.equal(occupied.status,202);
  await emailActions.idle();
  assert.ok(mails.every(m=>!m.subject.includes('смена адреса')));
  const accepted=await req('/auth/change-email',{newEmail:proposed,currentPassword:password},alice.cookie);
  assert.deepEqual(accepted,occupied);
  await req('/auth/forgot-password',{email:old});
  await emailActions.idle();
  const link=extract(proposed,'change-email');
  const staleReset=extract(old,'reset');
  const row=await pool.query('SELECT token_hash,new_email FROM skilltools_email_changes WHERE user_id=$1',[alice.data.id]);
  assert.deepEqual(row.rows,[{token_hash:tokenHash(link),new_email:proposed}]);
  assert.equal((await req('/me',undefined,alice.cookie)).data.email,old);
  assert.equal((await req('/auth/confirm-email-change',{token:link},bob.cookie)).data.code,'LINK_INVALID');
  assert.equal((await req('/auth/confirm-email-change',{token:link})).status,401);
  const confirm=()=>req('/auth/confirm-email-change',{token:link},alice.cookie);
  const racing=await Promise.all([confirm(),confirm()]);
  assert.deepEqual(racing.map(r=>r.status).sort(),[204,401]);
  assert.match(racing.find(r=>r.status===204).setCookie,/Max-Age=0/);
  assert.equal((await req('/me',undefined,extra.cookie)).status,401);
  assert.equal((await req('/auth/login',{email:old,password})).status,401);
  assert.equal((await req('/auth/reset-password',{token:staleReset,newPassword:'invalid old recovery password'})).data.code,'LINK_INVALID');
  const signed=await req('/auth/login',{email:proposed,password});
  assert.equal(signed.data.id,alice.data.id);
  assert.equal((await req('/me',undefined,signed.cookie)).data.emailVerified,true);
  assert.equal((await req('/worlds',undefined,signed.cookie)).data[0].id,world.data.id);
  assert.equal((await req('/me',undefined,bob.cookie)).data.id,bob.data.id);
  const identity=await pool.query('SELECT user_id FROM skilltools_oauth_identities WHERE provider=$1 AND subject=$2',[provider,scope]);
  assert.equal(identity.rows[0].user_id,alice.data.id);

  const next=scope+'-pending@example.com';
  assert.equal((await req('/auth/change-email',{newEmail:next,currentPassword:password},signed.cookie)).status,202);
  await emailActions.idle();
  const pending=extract(next,'change-email');
  const rotated=await req('/auth/change-password',{currentPassword:password,newPassword:'rotated synthetic password'},signed.cookie);
  assert.equal(rotated.status,204);
  assert.equal((await req('/auth/confirm-email-change',{token:pending},rotated.cookie)).data.code,'LINK_INVALID');

  const expired=scope+'-expired@example.com';
  await req('/auth/change-email',{newEmail:expired,currentPassword:'rotated synthetic password'},rotated.cookie);
  await emailActions.idle();
  const expiredToken=extract(expired,'change-email');
  await pool.query(`UPDATE skilltools_email_changes SET created_at=now()-interval '2 hours',
    expires_at=now()-interval '1 hour' WHERE token_hash=$1`,[tokenHash(expiredToken)]);
  assert.equal((await req('/auth/confirm-email-change',{token:expiredToken},rotated.cookie)).data.code,'LINK_INVALID');

  const conflictAddress=scope+'-conflict@example.com';
  await req('/auth/change-email',{newEmail:conflictAddress,currentPassword:'rotated synthetic password'},rotated.cookie);
  await emailActions.idle();
  const conflictToken=extract(conflictAddress,'change-email');
  // Simulate another account taking the address after issuance, without touching any real records.
  await pool.query('UPDATE skilltools_users SET email=$2 WHERE id=$1',[bob.data.id,conflictAddress]);
  const conflict=await req('/auth/confirm-email-change',{token:conflictToken},rotated.cookie);
  assert.equal(conflict.status,409);
  assert.equal(conflict.data.code,'EMAIL_UNAVAILABLE');
  assert.equal((await req('/auth/confirm-email-change',{token:conflictToken},rotated.cookie)).data.code,'LINK_INVALID');
  assert.equal((await req('/me',undefined,rotated.cookie)).data.email,proposed);
});
