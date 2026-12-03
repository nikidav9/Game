import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer as createBackend} from 'node:http';
import {createServer,preview} from 'vite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const configFile=fileURLToPath(new URL('../apps/web/vite.config.mjs',import.meta.url));
test('both Vite development and preview proxies deny operator routes before reaching the API',async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'skilltools-edge-vite.'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'dist'));
  await writeFile(join(root,'dist/index.html'),'<title>Vite edge test</title>');
  const proxyHeaders=[];
  const backend=createBackend((req,res)=>{proxyHeaders.push(req.headers['x-skilltools-client-ip']);res.end('api');}).listen(0,'127.0.0.1');
  await once(backend,'listening');
  t.after(()=>new Promise(resolve=>backend.close(resolve)));
  const proxy={'/api':{target:'http://127.0.0.1:'+backend.address().port,changeOrigin:false}};
  const baseConfig={root,configFile};
  const options={host:'127.0.0.1',port:0,proxy};
  const dev=await createServer({...baseConfig,server:options});
  await dev.listen();
  t.after(()=>dev.close());
  const live=await preview({...baseConfig,preview:options});
  t.after(()=>new Promise(resolve=>live.httpServer.close(resolve)));
  for(const instance of [dev,live]){
    const base='http://127.0.0.1:'+instance.httpServer.address().port;
    for(const path of ['/api/v1/internal','/api/v1/internal/readiness','/api/v1/internal/metrics?marker=safe']) {
      const result=await fetch(base+path);
      assert.equal(result.status,404);
      assert.doesNotMatch(await result.text(),/skilltools_http/);
    }
    const result=await fetch(base+'/api/v1/health',{headers:{'X-SkillTools-Client-IP':'192.0.2.10'}});
    assert.equal(result.status,200);
    assert.equal(await result.text(),'api');
  }
  assert.deepEqual(proxyHeaders,[undefined,undefined]);
});
