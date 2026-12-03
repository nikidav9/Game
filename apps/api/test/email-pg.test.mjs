import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApi } from '../src/http.mjs';
import { actionLink, createEmailActions, makeSmtpSender } from '../src/email-actions.mjs';
import { makePool, migrate, postgresStore } from '../src/store.mjs';
import { tokenHash } from '../src/password.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

test('email configuration only supports exact trusted-origin fragment links and TLS SMTP options', async () => {
  const token='x'.repeat(43);
  const link=new URL(actionLink('https://skilltools.example','reset',token));
  assert.equal(link.search,'');
  assert.equal(link.origin,'https://skilltools.example');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(link.hash.slice(1))),{auth:'reset',token});
  assert.throws(() => actionLink('https://skilltools.example/not-origin','reset',token));
  assert.throws(() => actionLink('https://skilltools.example','oops',token));
  await assert.rejects(makeSmtpSender({url:'smtp://smtp.example:587/?ignoreTLS=1',from:'mail@example.com'}),/Invalid SMTP settings/);
  await assert.rejects(makeSmtpSender({url:'https://smtp.example',from:'mail@example.com'}),/Invalid SMTP settings/);
  // Transport construction does not connect or send.
  assert.equal(typeof await makeSmtpSender({url:'smtps://smtp.example:465',from:'mail@example.com'}),'function');
});

const db = process.env.TEST_DATABASE_URL;
test('HTTP + PostgreSQL: opt-in verification and private, expiring, one-use email recovery', {
  timeout:15_000, skip:!db && 'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'
}, async (t) => {
  const pool=makePool(db);
  const scope=randomUUID();
  await migrate(pool);
  const store=postgresStore(pool);
  const received=[];
  const base='https://skilltools.example';
  const delivery=createEmailActions({store,origin:base,send:async message => {received.push(message);}});
  const server=createApi({store,engine,emailActions:delivery,verificationRequired:true});
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await delivery.idle();
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.end();
  });
  assert.throws(() => createApi({store,engine,verificationRequired:true}), /SMTP settings/);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(method,path,{input,cookie,from=origin}={}) => {
    const headers=cookie ? {cookie} : {};
    if(method==='POST') {headers.origin=from;headers['content-type']='application/json';}
    const res=await fetch(origin+'/api/v1'+path,{method,headers,body:input === undefined ? undefined : JSON.stringify(input)});
    return {status:res.status,data:res.status===204?undefined:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0],setCookie:res.headers.get('set-cookie')};
  };
  const submit=(path,input,options) => req('POST',path,{input,...options});
  const get=(path,cookie) => req('GET',path,{cookie});
  const capabilities=await get('/auth/capabilities');
  assert.deepEqual(capabilities.data,{emailActions:true,verificationRequired:true,oauthProviders:[]});
  const email=scope+'-learner@example.com';
  const registered=await submit('/auth/register',{email,password:'first test passphrase'});
  assert.equal(registered.status,201);
  const original=registered.cookie;
  assert.equal((await get('/me',original)).data.emailVerified,false);
  assert.equal((await get('/worlds',original)).data.code,'EMAIL_NOT_VERIFIED');
  assert.equal((await submit('/worlds',{}, {cookie:original})).status,403);
  await delivery.idle();
  assert.equal(received.length,1);
  function extract(index,purpose) {
    const mail=received[index];
    assert.equal(mail.to,email);
    const line=mail.text.split('\n').find(l=>l.startsWith('https:'));
    const link=new URL(line);
    assert.equal(link.origin,base);
    assert.equal(link.search,'');
    const params=new URLSearchParams(link.hash.slice(1));
    assert.equal(params.get('auth'),purpose);
    assert.match(params.get('token'),/^[a-zA-Z0-9_-]{43}$/);
    return params.get('token');
  }
  const verify=extract(0,'verify');
  const row=await pool.query('SELECT token_hash,purpose FROM skilltools_email_actions WHERE user_id=$1',[registered.data.id]);
  assert.deepEqual(row.rows,[{token_hash:tokenHash(verify),purpose:'verify'}]);
  assert.equal((await submit('/auth/verify-email',{token:verify},{from:'https://wrong.example'})).status,403);
  const resend=await submit('/auth/resend-verification',{email});
  const resendUnknown=await submit('/auth/resend-verification',{email:scope+'-absent@example.com'});
  assert.deepEqual(resend,resendUnknown);
  await delivery.idle();
  assert.equal(received.length,1,'same-address cooldown guarded even across independent requests');
  assert.equal((await submit('/auth/reset-password',{token:verify,newPassword:'invalid purpose passphrase'})).data.code,'LINK_INVALID');
  assert.equal((await submit('/auth/verify-email',{token:verify})).status,204);
  assert.equal((await submit('/auth/verify-email',{token:verify})).data.code,'LINK_INVALID');
  assert.equal((await get('/me',original)).data.emailVerified,true);
  assert.equal((await submit('/worlds',{}, {cookie:original})).status,201);
  assert.deepEqual((await submit('/auth/resend-verification',{email})).data,{accepted:true});
  await delivery.idle();
  assert.equal(received.length,1,'verified accounts do not send a new verification');

  const forgotUnknown=await submit('/auth/forgot-password',{email:scope+'-unknown@example.com'});
  const forgot=await submit('/auth/forgot-password',{email});
  assert.deepEqual(forgot,forgotUnknown);
  assert.equal(forgot.status,202);
  await delivery.idle();
  const expired=extract(1,'reset');
  await pool.query(`UPDATE skilltools_email_actions SET created_at=now()-interval '2 hours',
    expires_at=now()-interval '1 hour' WHERE token_hash=$1`,[tokenHash(expired)]);
  assert.equal((await submit('/auth/reset-password',{token:expired,newPassword:'reset test passphrase'})).data.code,'LINK_INVALID');
  await submit('/auth/forgot-password',{email});
  await delivery.idle();
  const reset=extract(2,'reset');
  assert.notEqual(reset,expired);
  assert.equal((await submit('/auth/verify-email',{token:reset})).data.code,'LINK_INVALID');
  const otherSession=(await submit('/auth/login',{email,password:'first test passphrase'})).cookie;
  const request={token:reset,newPassword:'reset test passphrase'};
  const racing=await Promise.all([submit('/auth/reset-password',request),submit('/auth/reset-password',request)]);
  assert.deepEqual(racing.map(r=>r.status).sort(),[204,400]);
  assert.match(racing.find(r=>r.status===204).setCookie,/Max-Age=0/);
  assert.equal((await get('/me',original)).status,401);
  assert.equal((await get('/me',otherSession)).status,401);
  assert.equal((await submit('/auth/login',{email,password:'first test passphrase'})).status,401);
  const relogin=await submit('/auth/login',{email,password:request.newPassword});
  assert.equal(relogin.status,200);
  assert.equal((await get('/worlds',relogin.cookie)).data.length,1);
});
