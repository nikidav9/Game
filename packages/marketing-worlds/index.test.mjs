import test from 'node:test';
import assert from 'node:assert/strict';
import { marketingWorlds } from '../../content/marketing-worlds.mjs';
import { advanceMarketingWorld, createMarketingWorld } from './index.mjs';

const ids = ['agency','online-school','store','mobile-app','b2b'];
const advance = (s, i) => advanceMarketingWorld(s, {optionId:marketingWorlds[s.trackId].chapters[s.chapter-1].choices[i].id});
function run(id, path) {
  let world = createMarketingWorld(id);
  for (const i of path) world = advance(world,i);
  return world;
}

test('all fictional campaigns present four different episodes with lessons and two viable action choices', () => {
  assert.deepEqual(Object.keys(marketingWorlds),ids);
  for (const [id,track] of Object.entries(marketingWorlds)) {
    assert.equal(track.chapters.length,4);
    assert.equal(new Set(track.chapters.map(({id})=>id)).size,4);
    assert.deepEqual(Object.keys(createMarketingWorld(id).metrics),Object.keys(track.metricLabels));
    for (const chapter of track.chapters) {
      assert.equal(chapter.lab.kind,'decision');
      assert.ok(chapter.npc.length && chapter.lesson.length > 35 && chapter.lab.prompt.length > 10);
      assert.equal(chapter.choices.length,2);
      assert.notEqual(chapter.choices[0].id,chapter.choices[1].id);
    }
  }
});

test('each world distinguishes success, failure, and at least one path back from crisis', () => {
  for (const id of ids) {
    const good = run(id,[0,0,0,0]), poor = run(id,[1,1,1,1]);
    assert.equal(good.status,'complete',id);
    assert.equal(good.ending,'success',id);
    assert.equal(poor.ending,'struggling',id);
    assert.notDeepEqual(good.metrics,poor.metrics,id);
    const paths = Array.from({length:15}, (_, number) => [number&1,(number>>1)&1,(number>>2)&1,(number>>3)&1]);
    assert.ok(paths.some(path=>run(id,path).history.some(report=>report.outcome==='recovery')),id);
  }
});

test('all branches preserve budgets, finite metrics, and learning access', () => {
  for (const id of ids) for (let mask=0;mask<16;mask++) {
    const world = run(id,[mask&1,(mask>>1)&1,(mask>>2)&1,(mask>>3)&1]);
    assert.deepEqual(world.history.map(r=>r.chapter),marketingWorlds[id].chapters.map(c=>c.id).reverse());
    assert.equal(world.report,world.history[0]);
    for (const report of world.history) {
      assert.ok(report.metrics.budget >= 0);
      assert.ok(Object.values(report.metrics).every(n=>n===null || Number.isFinite(n)));
      assert.ok(report.feedback.length > 50);
    }
  }
});

test('engine is deterministic and free of in-place mutations', () => {
  for (const id of ids) {
    const world = createMarketingWorld(id);
    const before = JSON.stringify(world);
    const a = advance(world,0);
    const b = advance(JSON.parse(before),0);
    assert.deepEqual(a,b);
    assert.equal(JSON.stringify(world),before);
    assert.equal(a.period,1);
    assert.equal(a.chapter,2);
  }
});

test('agency keeps verifiable sales separate from reporting claims', () => {
  const good = run('agency',[0,0,0,0]).metrics;
  const poor = run('agency',[1,1,1,1]).metrics;
  assert.equal(good.reportedSales,good.verifiedSales);
  assert.ok(poor.reportedSales > poor.verifiedSales);
  assert.equal(good.verifiedRevenue,good.verifiedSales*4300);
  assert.ok(good.trust > poor.trust);
});

test('low-CPL school campaign can lose money; quality approach respects course capacity', () => {
  const good = run('online-school',[0,0,0,0]).metrics;
  const poor = run('online-school',[1,1,1,1]).metrics;
  assert.ok(good.payments <= good.capacity);
  assert.ok(poor.cpl < good.cpl);
  assert.ok(good.costPerStudent < poor.costPerStudent);
  assert.ok(poor.profit < 0);
});

test('store compares checkout success, repeats, and contribution after returns', () => {
  const good = run('store',[0,0,0,0]).metrics;
  const poor = run('store',[1,1,1,1]).metrics;
  assert.ok(good.checkoutRate > poor.checkoutRate);
  assert.ok(good.orders>=good.repeats && good.orders>=good.returns);
  assert.equal(good.revenue,(good.orders-good.returns)*good.basket);
  assert.ok(good.contribution>poor.contribution);
});

test('app D30 appears only with a mature cohort and is not equal to installs; outcome assesses CAC and LTV', () => {
  const one = run('mobile-app',[0]).metrics;
  const two = run('mobile-app',[0,0]).metrics;
  const good = run('mobile-app',[0,0,0,0]).metrics;
  const poor = run('mobile-app',[1,1,1,1]).metrics;
  assert.equal(one.d30,null);
  assert.ok(two.d30>0);
  assert.ok(good.d30>0 && good.d30<1);
  assert.ok(good.ltv>good.cac && poor.ltv<poor.cac);
});

test('B2B separates open deals and accounts for 2-period maturation', () => {
  const first = run('b2b',[0]).metrics, third = run('b2b',[0,0,0]).metrics;
  assert.ok(first.proposals>0);
  assert.equal(first.closed,0);
  assert.equal(first.cac,null);
  assert.ok(third.totalClosed>0 && third.openPipeline>0);
  assert.equal(third.revenue,third.totalClosed*175000);
});

test('unknown world, out-of-order decisions, mutated period and completed campaign are rejected', () => {
  assert.throws(()=>createMarketingWorld('future'),RangeError);
  const a=createMarketingWorld('agency');
  assert.throws(()=>advanceMarketingWorld(a,{optionId:'optimize'}),RangeError);
  assert.throws(()=>advance({...a,period:9},0),RangeError);
  assert.throws(()=>advance(run('agency',[0,0,0,0]),0),RangeError);
});
