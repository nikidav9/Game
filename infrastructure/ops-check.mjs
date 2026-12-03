/*
 * Isolated regression checks only: creates a temp PostgreSQL cluster on a
 * random loopback port, an API and (for load) a Vite preview on loopback.
 * Never reads DATABASE_URL, real credentials or an existing deployment.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApi} from '../apps/api/src/http.mjs';
import {makePool,migrate,postgresStore} from '../apps/api/src/store.mjs';
import * as engine from '../packages/world-engine/marketing.mjs';

const runFile=promisify(execFile);
const repo=fileURLToPath(new URL('../',import.meta.url));
const mode=process.argv[2];
if (!['backup','load'].includes(mode)) throw new Error('Usage: node infrastructure/ops-check.mjs <backup|load>');
for (const name of ['PG_SERVER_BIN',...(mode==='backup'?['PG_CLIENT_BIN']:['K6_BIN'])]) {
  if (!process.env[name]) throw new Error('Set '+name+' to a compatible tool location.');
}
const serverBin=resolve(process.env.PG_SERVER_BIN);
const clientBin=mode==='backup'?resolve(process.env.PG_CLIENT_BIN):null;
const k6=mode==='load'?resolve(process.env.K6_BIN):null;
const scratch=await mkdtemp(join(tmpdir(),'skilltools-ops.'));
const cluster=join(scratch,'cluster'), pwfile=join(scratch,'password');
const password=randomUUID();
let pgPort;
const env={PATH:process.env.PATH,HOME:scratch,LC_ALL:'C',TZ:'UTC'};
const programs=(bin,file,args,options={})=>runFile(join(bin,file),args,{
  env:{...env,...(bin===serverBin&&process.env.PG_SERVER_LIB ? {LD_LIBRARY_PATH:resolve(process.env.PG_SERVER_LIB)} : {}),
    ...(bin===clientBin?{PGPASSWORD:password}:{})},
  timeout:20_000,...options});
const endpoint=(name)=>'postgresql://postgres:'+password+'@127.0.0.1:'+pgPort+'/'+name;
const servers=[],pools=[];
let pgStarted=false;

async function close(server) {
  if (server?.listening) await new Promise(resolve=>server.close(resolve));
}
async function newApi(pool) {
  const server=createApi({store:postgresStore(pool),engine,log:console.error});
  servers.unshift(server);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return 'http://127.0.0.1:'+server.address().port;
}
async function request(base,path,{payload,cookie,expect=200}={}) {
  const headers={...(cookie?{cookie}:{}),...(payload?{origin:base,'content-type':'application/json'}:{})};
  const res=await fetch(base+'/api/v1'+path,{method:payload?'POST':'GET',headers,
    body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(6000)});
  assert.equal(res.status,expect,path+' unexpected status');
  return {body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
async function registerWorld(base,{advance=false}={}) {
  const credentials={email:'ops-'+randomUUID()+'@example.test',password:'isolated smoke '+randomUUID()};
  const reg=await request(base,'/auth/register',{payload:credentials,expect:201});
  const cookie=reg.cookie;
  assert.ok(cookie);
  const {body:world}=await request(base,'/worlds',{cookie,payload:{profile:{name:'Тестовый герой',avatar:'hero1'}},expect:201});
  assert.equal(world.state.week,0);
  if (!advance) return {credentials,cookie,id:world.id};
  const {body:next}=await request(base,'/worlds/'+world.id+'/advance',{
    cookie,payload:{decision:{audience:'neighbors',channel:'local',offer:'quality',budget:3500,
      retention:'loyalty',strategy:'balanced'},expectedVersion:0,idempotencyKey:randomUUID()}});
  assert.equal(next.state.week,1);
  assert.equal(next.version,1);
  return {credentials,cookie,id:world.id,next};
}

try {
  const reservation=createServer();
  reservation.listen(0,'127.0.0.1');
  await once(reservation,'listening');
  pgPort=reservation.address().port;
  await close(reservation);
  await writeFile(pwfile,password+'\n',{mode:0o600});
  try {
    await programs(serverBin,'initdb',['-D',cluster,'-U','postgres','--locale=C','--encoding=UTF8','--auth=scram-sha-256','--pwfile='+pwfile]);
  } finally { await rm(pwfile,{force:true}); }
  await programs(serverBin,'pg_ctl',['-D',cluster,'-l',join(scratch,'postgres.log'),
    '-o',`-h 127.0.0.1 -p ${pgPort} -k ''`,'-w','start']).catch(async error=>{
    const log=await readFile(join(scratch,'postgres.log'),'utf8').catch(()=>undefined);
    if(log) console.error(log);
    throw error;
  });
  pgStarted=true;
  const bootstrap=makePool(endpoint('postgres'));
  pools.push(bootstrap);
  await bootstrap.query('CREATE DATABASE skilltools_source');
  const source=makePool(endpoint('skilltools_source'));
  pools.push(source);
  await migrate(source);
  const migrations=(await source.query('SELECT max(version) AS version FROM skilltools_migrations')).rows[0].version;
  const serverVersion=(await source.query('SHOW server_version')).rows[0].server_version;
  console.log(`PostgreSQL ${serverVersion}; Node ${process.version}; migration ${migrations}`);
  const api=await newApi(source);
  if (mode==='backup') {
    const seed=await registerWorld(api,{advance:true});
    const dump=join(scratch,'skilltools.dump');
    const pgArgs=['--host','127.0.0.1','--port',String(pgPort),'--username','postgres','--no-owner','--no-acl'];
    await programs(clientBin,'pg_dump',[...pgArgs,'--dbname','skilltools_source','--format','custom','--file',dump]);
    const size=(await stat(dump)).size;
    assert.ok(size>0);
    const archive=await programs(clientBin,'pg_restore',['--list',dump]);
    assert.match(archive.stdout,/skilltools_worlds/);
    await bootstrap.query('CREATE DATABASE skilltools_restore');
    await programs(clientBin,'pg_restore',[...pgArgs,'--dbname','skilltools_restore','--exit-on-error',dump]);
    const restored=makePool(endpoint('skilltools_restore'));
    pools.push(restored);
    assert.deepEqual((await restored.query('SELECT max(version) AS version FROM skilltools_migrations')).rows,
      [{version:migrations}]);
    assert.deepEqual((await restored.query('SELECT count(*)::int AS users FROM skilltools_users')).rows,
      [{users:1}]);
    assert.deepEqual((await restored.query('SELECT count(*)::int AS decisions FROM skilltools_decisions')).rows,
      [{decisions:1}]);
    const verify=await newApi(restored);
    const login=await request(verify,'/auth/login',{payload:seed.credentials});
    const {body:worlds}=await request(verify,'/worlds',{cookie:login.cookie});
    assert.equal(worlds.length,1);
    assert.equal(worlds[0].id,seed.id);
    assert.deepEqual(worlds[0].state,seed.next.state);
    assert.equal(worlds[0].version,seed.next.version);
    console.log(`PASS: real archive (${size} bytes), verified by pg_restore --list, restored into a separate DB, then API re-login and full state comparison.`);
  } else {
    await stat(join(repo,'apps/web/dist/index.html')).catch(()=>{throw new Error('Run npm run build before load smoke.');});
    const {preview}=await import('vite');
    const accounts=[];
    for (let n=0;n<4;n++){
      const {id,cookie}=await registerWorld(api);
      accounts.push({id,cookie});
    }
    const web=await preview({root:join(repo,'apps/web'),configFile:join(repo,'apps/web/vite.config.mjs'),
      preview:{host:'127.0.0.1',port:0,strictPort:true,proxy:{'/api':{target:api,changeOrigin:false}}}});
    servers.unshift(web.httpServer);
    const summary=join(scratch,'k6.json');
    const load=await runFile(k6,['run','--quiet','--no-usage-report','--summary-export',summary,join(repo,'infrastructure/ops-k6.js')],
      {env:{...env,SKILLTOOLS_URL:'http://127.0.0.1:'+web.httpServer.address().port,
        SKILLTOOLS_OPS_SESSIONS:JSON.stringify(accounts)},timeout:30_000});
    process.stdout.write(load.stdout);
    const {metrics}=JSON.parse(await readFile(summary,'utf8'));
    assert.ok(metrics.checks.value>.99);
    assert.ok(metrics.http_req_failed.value<.01);
    assert.ok(metrics.http_req_duration['p(95)']<600);
    console.log('PASS: k6 loopback smoke; request count, p95 and check rates in summary above.');
  }
} finally {
  for (const server of servers) await close(server);
  for (const pool of pools) await pool.end();
  if (pgStarted) await programs(serverBin,'pg_ctl',['-D',cluster,'-w','-m','fast','stop']);
  await rm(scratch,{recursive:true,force:true});
}
