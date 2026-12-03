import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createApi } from '../src/http.mjs';
import { createOAuth,loadOAuthProviders,oauthCallback } from '../src/oauth.mjs';
import { makePool,migrate,postgresStore } from '../src/store.mjs';
import { tokenHash } from '../src/password.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;};
const close=async server=>{if(server?.listening)await new Promise(resolve=>server.close(resolve));};
const digest=value=>createHash('sha256').update(value).digest('base64url');

test('OAuth providers use official fixed origins, paired credentials and exact callbacks', () => {
  assert.deepEqual(loadOAuthProviders({}),{});
  assert.throws(()=>loadOAuthProviders({GOOGLE_OAUTH_CLIENT_ID:'only-one'}),/requires both/);
  const providers=loadOAuthProviders({GOOGLE_OAUTH_CLIENT_ID:'mock',GOOGLE_OAUTH_CLIENT_SECRET:'fixture',
    GITHUB_OAUTH_CLIENT_ID:'mock',GITHUB_OAUTH_CLIENT_SECRET:'fixture'});
  assert.equal(new URL(providers.google.authorize).origin,'https://accounts.google.com');
  assert.equal(new URL(providers.github.authorize).origin,'https://github.com');
  assert.equal(oauthCallback('https://skilltools.example','google'),'https://skilltools.example/api/v1/auth/oauth/google/callback');
  assert.throws(()=>oauthCallback('https://user@skilltools.example','google'));
  assert.throws(()=>oauthCallback('https://skilltools.example/extra','google'));
  assert.throws(()=>oauthCallback('https://skilltools.example','unknown'));
});

const db=process.env.TEST_DATABASE_URL;
test('OAuth HTTP + PostgreSQL: both mock providers, PKCE browser binding, one-use expiry, verified email and no auto-link', {
  timeout:15_000,skip:!db && 'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'
},async t=>{
  const pool=makePool(db);
  const scope=randomUUID();
  await migrate(pool);
  const store=postgresStore(pool);
  const cases={};
  const calls=[];
  const authorize=new Map();
  let callbackOrigin;
  let api;
  let leakedRedirects=0;
  const mock=createServer(async(req,res)=>{
    const target=new URL(req.url,'http://mock.invalid');
    const [, provider, action]=target.pathname.split('/');
    const send=(code,value)=>{
      res.statusCode=code;
      res.setHeader('content-type','application/json; charset=utf-8');
      res.end(JSON.stringify(value));
    };
    if(action==='redirect-sink'){leakedRedirects++;return send(200,{access_token:'must-not-arrive'});}
    if(action==='token') {
      const parts=[];
      for await(const part of req) parts.push(part);
      const form=new URLSearchParams(Buffer.concat(parts).toString('utf8'));
      const code=form.get('code');
      calls.push({provider,action,code});
      const spec=cases[code];
      if(!spec || form.get('client_secret')!==provider+'-secret' || form.get('client_id')!==provider+'-client'
        || form.get('grant_type')!=='authorization_code' || form.get('redirect_uri')!==oauthCallback(callbackOrigin,provider)
        || digest(form.get('code_verifier')??'')!==authorize.get(code)) return send(401,{error:'bad-exchange'});
      if(spec.redirect){res.writeHead(302,{Location:'/'+provider+'/redirect-sink'});return res.end();}
      return send(200,{access_token:'access_'+code,token_type:'bearer'});
    }
    const token=req.headers.authorization;
    const code=token?.startsWith('Bearer access_') ? token.slice('Bearer access_'.length) : '';
    const spec=cases[code];
    if(!spec)return send(401,{error:'invalid-token'});
    calls.push({provider,action,code});
    if(provider==='google'&&action==='userinfo')
      return send(200,{sub:spec.subject,email:spec.email,email_verified:spec.verified});
    if(provider==='github'&&action==='userinfo') return send(200,{id:spec.subject,email:'untrusted@example.org'});
    if(provider==='github'&&action==='emails')
      return send(200,[{email:spec.email,primary:true,verified:spec.verified},{email:'secondary@example.org',primary:false,verified:true}]);
    return send(404,{error:'not-found'});
  });
  const providerBase=await listen(mock);
  t.after(async()=>{
    await close(api);
    await close(mock);
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.end();
  });
  const config=Object.fromEntries(['google','github'].map(provider=>[provider,{
    clientId:provider+'-client',secret:provider+'-secret',authorize:providerBase+'/'+provider+'/authorize',
    token:providerBase+'/'+provider+'/token',user:providerBase+'/'+provider+'/userinfo',emails:providerBase+'/'+provider+'/emails',
    scope:provider==='google'?'openid email':'user:email'
  }]));
  // The trusted callback origin comes from deployment setup, never Home/Host
  // headers. This harness discovers its own listener before wiring the module.
  let oauth;
  api=createApi({store,engine,oauth:{
    providers:Object.keys(config),
    start:(...args)=>oauth.start(...args),
    complete:(...args)=>oauth.complete(...args),
    landing:(...args)=>oauth.landing(...args)
  }});
  callbackOrigin=await listen(api);
  oauth=createOAuth({store,providers:config,origin:callbackOrigin,log:()=>{}});
  const http=(path,{method='GET',origin=callbackOrigin,cookie,body}={}) => fetch(callbackOrigin+'/api/v1'+path,{
    method,redirect:'manual',headers:{...(cookie?{cookie}:{}),...(method==='POST'?{origin}:{}),
      ...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined
  });
  const start=async(provider,code)=>{
    const response=await http('/auth/oauth/'+provider+'/start',{method:'POST'});
    assert.equal(response.status,200);
    const cookies=response.headers.getSetCookie();
    assert.equal(cookies.length,1);
    assert.match(cookies[0],/HttpOnly; SameSite=Lax; Max-Age=600/);
    const binder=cookies[0].split(';')[0];
    const location=new URL((await response.json()).authorizationUrl);
    const params=location.searchParams;
    assert.equal(location.origin,providerBase);
    assert.equal(params.get('redirect_uri'),oauthCallback(callbackOrigin,provider));
    assert.equal(params.get('code_challenge_method'),'S256');
    assert.match(params.get('code_challenge'),/^[a-zA-Z0-9_-]{43}$/);
    authorize.set(code,params.get('code_challenge'));
    return {binder,state:params.get('state')};
  };
  const callback=async(provider,req,code,{binder=req.binder,error,dup=false}={})=>{
    const params=new URLSearchParams({state:req.state});
    if(code)params.set('code',code);
    if(error)params.set('error',error);
    if(dup)params.append('state',req.state);
    const response=await http('/auth/oauth/'+provider+'/callback?'+params,{cookie:binder});
    assert.equal(response.status,303);
    assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    const location=new URL(response.headers.get('location'));
    assert.equal(location.origin,callbackOrigin);
    assert.equal(location.search,'');
    assert.equal(location.pathname,'/');
    const cookies=response.headers.getSetCookie();
    return {outcome:new URLSearchParams(location.hash.slice(1)).get('oauth'),
      session:cookies.find(c=>c.startsWith('skilltools_session='))?.split(';')[0],cookies};
  };

  assert.deepEqual((await (await http('/auth/capabilities')).json()).oauthProviders,['google','github']);
  assert.equal((await http('/auth/oauth/google/start',{method:'POST',origin:'https://wrong.example'})).status,403);
  const email=scope+'-google@example.com';
  cases.google_new={subject:'s-'+scope,email,verified:true};
  const initial=await start('google','google_new');
  const bound=await pool.query('SELECT browser_hash FROM skilltools_oauth_states WHERE state_hash=$1',[tokenHash(initial.state)]);
  assert.deepEqual(bound.rows,[{browser_hash:tokenHash(initial.binder.split('=')[1])}]);
  assert.equal((await callback('github',initial,'google_new')).outcome,'failed');
  assert.equal((await callback('google',initial,'google_new',{binder:'skilltools_oauth='+'x'.repeat(43)})).outcome,'failed');
  assert.equal((await callback('google',initial,'google_new',{dup:true})).outcome,'failed');
  assert.equal(calls.length,0);
  const racing=await Promise.all([callback('google',initial,'google_new'),callback('google',initial,'google_new')]);
  assert.deepEqual(racing.map(r=>r.outcome).sort(),['failed','success']);
  const success=racing.find(r=>r.outcome==='success');
  assert.match(success.cookies[0],/Max-Age=0/);
  assert.match(success.cookies[1],/HttpOnly; SameSite=Strict/);
  const signed=await (await http('/me',{cookie:success.session})).json();
  assert.equal(signed.email,email);
  assert.equal(signed.emailVerified,true);

  cases.google_again={subject:cases.google_new.subject,email:scope+'-changed@example.com',verified:true};
  const again=await callback('google',await start('google','google_again'),'google_again');
  assert.equal(again.outcome,'success');
  assert.equal((await (await http('/me',{cookie:again.session})).json()).id,signed.id);
  cases.github_collision={subject:649110,email,verified:true};
  assert.equal((await callback('github',await start('github','github_collision'),'github_collision')).outcome,'account-exists');
  const passwordEmail=scope+'-password@example.com';
  const register=await http('/auth/register',{method:'POST',body:{email:passwordEmail,password:'private fixture password'}});
  assert.equal(register.status,201);
  cases.google_collision={subject:'other-'+scope,email:passwordEmail,verified:true};
  const collision=await callback('google',await start('google','google_collision'),'google_collision');
  assert.equal(collision.outcome,'account-exists');
  assert.equal(collision.session,undefined);

  cases.github_unverified={subject:649112,email:scope+'-bad@example.com',verified:false};
  const badEmail=await callback('github',await start('github','github_unverified'),'github_unverified');
  assert.equal(badEmail.outcome,'not-verified');
  cases.github_new={subject:649114,email:scope+'-github@example.com',verified:true};
  const fromGitHub=await callback('github',await start('github','github_new'),'github_new');
  assert.equal(fromGitHub.outcome,'success');
  assert.equal((await (await http('/me',{cookie:fromGitHub.session})).json()).email,cases.github_new.email);
  const expired=await start('google','google_expired');
  await pool.query("UPDATE skilltools_oauth_states SET expires_at=now()-interval '1 second' WHERE state_hash=$1",[tokenHash(expired.state)]);
  assert.equal((await callback('google',expired,'google_expired')).outcome,'failed');
  assert.equal((await callback('google',await start('google','cancelled'),null,{error:'access_denied'})).outcome,'cancelled');

  cases.github_redirect={subject:290172,email:scope+'-redirect@example.com',verified:true,redirect:true};
  assert.equal((await callback('github',await start('github','github_redirect'),'github_redirect')).outcome,'failed');
  assert.equal(leakedRedirects,0);
});
