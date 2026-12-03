import test from 'node:test';
import assert from 'node:assert/strict';
import {
  offlineCafeChapters,offlineCafeChoices,offlineCafeDecision,offlineCafeMaxWeeks,replayOfflineCafe,
} from '../content/offline-cafe-campaign.mjs';
import {advanceWorld,initialWorld} from '../packages/world-engine/marketing.mjs';

const durable=['neighbor-quality','office-breakfast','student-combo','regular-guest','test-local-offers','neighbor-quality'];

test('public cafe campaign reuses six authored chapters, the fixed opening world, and immutable choices',()=>{
  const world=replayOfflineCafe([]);
  assert.deepEqual(world,initialWorld());
  assert.equal(offlineCafeChapters.length,6);
  assert.deepEqual(offlineCafeChapters.map(c=>c.id),[1,2,3,4,5,6]);
  assert.ok(offlineCafeChapters.every(c=>c.npc&&c.theory&&c.objective));
  assert.equal(new Set(offlineCafeChoices.map(({id})=>id)).size,offlineCafeChoices.length);
  assert.ok(offlineCafeChoices.every(({decision})=>Object.isFrozen(decision)));
  const decision=offlineCafeDecision(world,'neighbor-quality');
  decision.budget=99;
  assert.equal(offlineCafeDecision(world,'neighbor-quality').budget,3500);
  assert.equal(world.week,0);
});

test('saved scenario IDs replay exact deterministic engine state and reach a successful end',()=>{
  const world=replayOfflineCafe(durable);
  assert.deepEqual(world,replayOfflineCafe(JSON.parse(JSON.stringify(durable))));
  assert.equal(world.week,6);
  assert.equal(world.status,'won');
  assert.equal(world.forecast.weeks.length,12);
  assert.ok(world.forecast.totalProfit>0);
  const gradual=durable.reduce((state,id)=>advanceWorld(state,offlineCafeDecision(state,id)),initialWorld());
  assert.deepEqual(world,gradual);
  assert.deepEqual(world.history.toReversed().map(r=>r.chapter),[1,2,3,4,5,6]);
  assert.ok(world.history[0].metrics.visitorsPerDay>12);
});

test('retention raises returning visits, and competition week makes two real A/B variants available',()=>{
  const world=replayOfflineCafe(durable);
  const retention=world.history.find(row=>row.week===4);
  const prior=world.history.find(row=>row.week===3);
  assert.ok(retention.metrics.returning>prior.metrics.returning);
  assert.equal(retention.branch,'retention');
  const fifth=world.history.find(row=>row.week===5);
  assert.ok(fifth.competitiveEvent);
  assert.equal(fifth.branch,'experiment');
  const [a,b]=fifth.metrics.comparison;
  assert.notEqual(a.offer,b.offer);
  assert.ok(a.impressions>0&&b.impressions>0);
});

test('an unprofitable advertisement produces a real crisis, clamps future spend, and is recoverable',()=>{
  const bad=replayOfflineCafe(['wide-discount']);
  assert.ok(bad.crisis&&bad.profit<0);
  assert.equal(offlineCafeDecision(bad,'wide-discount').budget,bad.adLimit);
  const recovered=replayOfflineCafe(['wide-discount','restore-cafe','neighbor-quality','regular-guest','test-local-offers','office-breakfast']);
  assert.equal(recovered.history.find(row=>row.week===2).branch,'recovery');
  assert.equal(recovered.crisis,false);
  assert.equal(recovered.status,'won');
});

test('map/SEO spend does not produce immediate paid visits, but later reports show its attributed conversions',()=>{
  const world=replayOfflineCafe(['maps-search','neighbor-quality','office-breakfast','regular-guest']);
  const initial=world.history.at(-1), later=world.history[0];
  assert.equal(initial.metrics.impressions,0);
  assert.equal(initial.metrics.seoConversions,0);
  assert.ok(later.metrics.seoConversions>0);
});

test('invalid saved formats, unsanitized choices, extra turns after ending and excessive lengths never replay',()=>{
  assert.throws(()=>replayOfflineCafe(null),TypeError);
  assert.throws(()=>replayOfflineCafe({0:'neighbor-quality',length:1}),TypeError);
  assert.throws(()=>replayOfflineCafe(Array(2)),RangeError);
  assert.throws(()=>replayOfflineCafe(Object.assign(['neighbor-quality'],{x:1})),RangeError);
  assert.throws(()=>replayOfflineCafe(['__proto__']),RangeError);
  assert.throws(()=>replayOfflineCafe([{id:'neighbor-quality',budget:1}]),RangeError);
  assert.throws(()=>replayOfflineCafe([...durable,'neighbor-quality']),RangeError);
  assert.throws(()=>replayOfflineCafe(Array(offlineCafeMaxWeeks+1).fill('wide-discount')),RangeError);
  const longest=replayOfflineCafe(Array(offlineCafeMaxWeeks).fill('wide-discount'));
  assert.equal(longest.week,offlineCafeMaxWeeks);
  assert.equal(longest.status,'active');
  assert.throws(()=>offlineCafeDecision(longest,'restore-cafe'),RangeError);
});
