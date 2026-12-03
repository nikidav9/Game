import test from 'node:test';
import assert from 'node:assert/strict';
import {createRunner} from '../apps/code-runner/index.mjs';
import {configuredGrader} from '../packages/tech-grade/client.mjs';

test('standalone checker actually grades over HTTP and rejects unrelated requests',async()=>{
  const server=createRunner();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address='http://127.0.0.1:'+server.address().port;
  try {
    assert.equal((await fetch(address+'/health')).status,200);
    assert.equal((await fetch(address+'/api/v1/worlds')).status,404);
    assert.equal((await fetch(address+'/grade',{method:'POST',body:'abc'})).status,415);
    const grade=configuredGrader(address);
    assert.equal((await grade('python','totals','def total(a,b):\n    return a*b')).passed,true);
    assert.equal((await grade('sql','filter','SELECT id,product_id,quantity FROM orders')).passed,false);
  }finally{await new Promise(resolve=>server.close(resolve))}
});
