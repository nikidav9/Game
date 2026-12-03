import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod,mkdir,mkdtemp,rm,symlink,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { inspectCertificates,parseDeploymentEnv,preflight,validateDeploymentEnv } from './preflight.mjs';

const spawn=promisify(execFile);
const tool=fileURLToPath(new URL('./preflight.mjs',import.meta.url));
const domain='skilltools-preflight.training.invalid-placeholder';
const admin='admin_'+ 'a'.repeat(36);
const app='app_'+ 'b'.repeat(36);
const base={
  LIVE_DOMAIN:domain,TLS_DIR:'/tmp/test-certs',
  POSTGRES_ADMIN_PASSWORD:admin,POSTGRES_APP_PASSWORD:app,
};
const text=(o)=>Object.entries(o).map(([k,v])=>k+'='+v).join('\n')+'\n';
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'skilltools-preflight-test.'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('reads only literal deployment.env settings and never evaluates shell expressions',()=>{
  const parsed=parseDeploymentEnv('\ufeff# header\r\n'+text(base)+
    "SMTP_URL='smtp://user:pass%21@mailer.training.invalid-placeholder:587'\n"+
    "GOOGLE_OAUTH_CLIENT_SECRET='literal$SECRET'   # comment\n"+
    'MAIL_FROM=account@mailer.training.invalid-placeholder # sender\n');
  assert.deepEqual(parsed.errors,[]);
  assert.equal(parsed.values.GOOGLE_OAUTH_CLIENT_SECRET,'literal$SECRET');
  assert.equal(parsed.values.MAIL_FROM,'account@mailer.training.invalid-placeholder');
  for(const payload of [
    'GOOGLE_OAUTH_CLIENT_ID=$SECRET\n',
    'GOOGLE_OAUTH_CLIENT_ID="${VAR}"\n',
    'export GOOGLE_OAUTH_CLIENT_ID=token\n',
    'GOOGLE_OAUTH_CLIENT_ID=$(touch forbidden)\n',
    'GOOGLE_OAUTH_CLIENT_ID="line one\nline two"\n',
    'GOOGLE_OAUTH_CLIENT_ID="escaped\\tchar"\n',
    'APP_ORIGIN=https://override.training.invalid-placeholder\n',
  ])assert.ok(parseDeploymentEnv(payload).errors.length>0);
  assert.equal(parseDeploymentEnv('LIVE_DOMAIN=one\nLIVE_DOMAIN=two\n').errors[0].line,2);
});
test('enforces domain, safe distinct secrets, and static proxy addresses outside the dynamic pool',()=>{
  assert.deepEqual(validateDeploymentEnv(base).errors,[]);
  const result=validateDeploymentEnv({...base,LIVE_DOMAIN:'http://example.org:8080',TLS_DIR:'relative',
    POSTGRES_APP_PASSWORD:admin,LIVE_EDGE_WEB_IP:'172.31.219.9'});
  for(const key of ['LIVE_DOMAIN','TLS_DIR','POSTGRES_APP_PASSWORD','LIVE_EDGE_WEB_IP'])
    assert.ok(result.errors.some(row=>row.key===key));
  assert.ok(validateDeploymentEnv({...base,POSTGRES_ADMIN_PASSWORD:'common-dev-password'}).errors.length);
  assert.ok(validateDeploymentEnv({...base,LIVE_EDGE_SUBNET:'172.31.219.1/28'}).errors.length);
  assert.ok(validateDeploymentEnv({...base,LIVE_EDGE_DYNAMIC_RANGE:'172.31.220.8/29'}).errors.length);
  assert.ok(validateDeploymentEnv({...base,LIVE_EDGE_SUBNET:'203.0.113.0/28'}).errors.length);
});
test('verifies TLS SMTP scheme, mail verification gate, and OAuth pairs without provider access',()=>{
  const result=validateDeploymentEnv({...base,REQUIRE_VERIFIED_EMAIL:'1',SMTP_URL:'smtps://u:pass%21@relay.training.invalid-placeholder:465',
    MAIL_FROM:'noreply@relay.training.invalid-placeholder',GOOGLE_OAUTH_CLIENT_ID:'test-id',GOOGLE_OAUTH_CLIENT_SECRET:'fixture-secret'});
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(result.modes,{mail:true,verifiedEmail:true,google:true,github:false});
  assert.ok(validateDeploymentEnv({...base,REQUIRE_VERIFIED_EMAIL:'1'}).errors.some(x=>x.key==='SMTP_URL'));
  assert.ok(validateDeploymentEnv({...base,SMTP_URL:'https://remote.training.invalid-placeholder',MAIL_FROM:'x@relay.training.invalid-placeholder'}).errors.length);
  assert.ok(validateDeploymentEnv({...base,SMTP_URL:'smtp://user:%z1@relay.training.invalid-placeholder',MAIL_FROM:'x@relay.training.invalid-placeholder'}).errors.length);
  assert.ok(validateDeploymentEnv({...base,GITHUB_OAUTH_CLIENT_ID:'half'}).errors.some(x=>x.key==='GITHUB_OAUTH_CLIENT_SECRET'));
  assert.ok(validateDeploymentEnv(base,{environment:{POSTGRES_APP_PASSWORD:'other-override'}}).errors.some(x=>x.key==='POSTGRES_APP_PASSWORD'));
  assert.deepEqual(validateDeploymentEnv(base,{environment:{POSTGRES_APP_PASSWORD:app}}).errors,[]);
});
test('requires a protected regular env file and produces only redacted failure output',async(t)=>{
  const dir=await temp(t);
  const envFile=join(dir,'deployment.env');
  const link=join(dir,'link');
  await writeFile(envFile,text(base),{mode:0o644});
  assert.ok((await preflight(envFile)).errors.length);
  await chmod(envFile,0o600);
  assert.deepEqual((await preflight(envFile)).errors,[]);
  await symlink(envFile,link);
  assert.ok((await preflight(link)).errors.length);
  const run=await spawn(process.execPath,[tool,envFile],{env:{}});
  assert.match(run.stdout,/Локальная конфигурация проверена/);
  assert.doesNotMatch(run.stdout+run.stderr,new RegExp([domain,admin,app].join('|')));
  await writeFile(envFile,text({...base,SMTP_URL:'https://do-not-log-this-credential@relay.training.invalid-placeholder'}));
  await assert.rejects(spawn(process.execPath,[tool,envFile],{env:{}}),err=>{
    assert.equal(err.code,1);
    assert.match(err.stderr,/SMTP_URL/);
    assert.doesNotMatch(err.stdout+err.stderr,/do-not-log-this-credential|relay\.training/);
    return true;
  });
});
test('optionally checks the SAN, time window and key, and rejects files outside the mounted directory',async(t)=>{
  try{await spawn('openssl',['version']);}catch{t.skip('openssl is required for generating ephemeral fixtures');return;}
  const dir=await temp(t);
  const tls=join(dir,'tls');
  await mkdir(tls);
  const key=join(tls,'privkey.pem'), cert=join(tls,'fullchain.pem'), outside=join(dir,'outside.pem');
  await spawn('openssl',[
    'req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj','/CN='+domain,
    '-addext','subjectAltName=DNS:'+domain,'-keyout',key,'-out',cert,
  ]);
  await chmod(key,0o600);
  const checked=await inspectCertificates(tls,domain);
  assert.deepEqual(checked.errors,[]);
  assert.equal(checked.warnings.length,1);
  assert.ok((await inspectCertificates(tls,'wrong.training.invalid-placeholder')).errors.some(e=>e.key==='LIVE_DOMAIN'));
  assert.ok((await inspectCertificates(tls,domain,{now:Date.now()+3*86_400_000})).errors.some(e=>e.key==='TLS_DIR'));
  const envFile=join(dir,'deployment.env');
  await writeFile(envFile,text({...base,TLS_DIR:tls}),{mode:0o600});
  assert.deepEqual((await preflight(envFile,{checkTls:true})).errors,[]);
  await spawn('openssl',['genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:2048','-out',outside]);
  await rm(key);
  await symlink(outside,key);
  const wrong=await inspectCertificates(tls,domain);
  assert.ok(wrong.errors.some(e=>e.message.includes('privkey.pem')));
  await rm(key);
  await writeFile(key,await import('node:fs/promises').then(x=>x.readFile(outside)),{mode:0o600});
  assert.ok((await inspectCertificates(tls,domain)).errors.some(e=>e.message.includes('не соответствует')));
});
