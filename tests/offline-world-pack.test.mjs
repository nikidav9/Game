import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorldPack,openWorldPack,sealWorldPack,localWorldSummary} from '../apps/web/src/offline-world-pack.mjs';
const world={id:'private-world-id',version:7,profile:{name:'PRIVATE-HERO',email:'private@example.test'},state:{title:'Кофейня',chapter:2,week:7,budget:42000,history:[{private:'private-history'}],token:'secret'}};
const phrase='test private weather flower';
test('offline copy contains only selected world facts and can update an encrypted note',async()=>{
  const clean=localWorldSummary(world);
  assert.deepEqual(clean.metrics,{budget:42000});
  assert.equal(clean.version,7);
  assert.doesNotMatch(JSON.stringify(clean),/private|PRIVATE|secret/);
  const original=await createWorldPack(world,phrase);
  const opened=await openWorldPack(original,phrase);
  assert.equal(opened.snapshot.title,'Кофейня');
  const next=await sealWorldPack({...opened.snapshot,note:'Сравнить условия кейса'},opened.key,original.salt);
  assert.notDeepEqual(next.iv,original.iv);
  assert.equal((await openWorldPack(next,phrase)).snapshot.note,'Сравнить условия кейса');
});
test('offline copy rejects an incorrect phrase, short phrase and damaged data',async()=>{
  const record=await createWorldPack(world,phrase);
  await assert.rejects(openWorldPack(record,'another long test phrase'));
  await assert.rejects(createWorldPack(world,'1'));
  const damaged=record.data.slice(0);
  new Uint8Array(damaged)[0]^=1;
  await assert.rejects(openWorldPack({...record,data:damaged},phrase));
});
