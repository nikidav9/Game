import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIENCES, CHANNELS, CHAPTERS, OFFERS, RETENTION, calculateMetrics,
  createMarketingConfig, initialWorld, advanceWorld, saturatedImpressions,
} from '../packages/world-engine/marketing.mjs';

const good = { audience: 'neighbors', channel: 'local', offer: 'quality', budget: 3500, retention: 'loyalty' };
const bad = { audience: 'office', channel: 'social', offer: 'discount', budget: 10000 };
const run = (requested, count) => {
  let world = initialWorld();
  for (let i = 0; i < count && world.status === 'active'; i++) {
    world = advanceWorld(world, { ...requested, budget: Math.min(world.adLimit, requested.budget) });
  }
  return world;
};

test('initial state follows the brief and advancing is pure, deterministic, and serializable', () => {
  const state = initialWorld();
  const initial = JSON.stringify(state);
  assert.deepEqual([state.week, state.visitors, state.budget, state.trust, state.chapter, state.stage], [0, 12, 50000, 70, 1, 1]);
  assert.equal(state.config.grossMargin, .60);
  assert.equal(state.config.averageCheck, 450);
  assert.deepEqual(advanceWorld(state, good), advanceWorld(JSON.parse(initial), good));
  assert.equal(JSON.stringify(state), initial);
  assert.equal(advanceWorld(state, good).week, 1);
});

test('marketing formulas use the proper denominators and separate attribution from business profit', () => {
  const r = calculateMetrics({ impressions: 1200, clicks: 60, conversions: 12, spend: 600, adRevenue: 1800,
    adGrossProfit: 900, revenue: 4500, grossProfit: 2500, operatingCosts: 800, retentionCosts: 100,
    newCustomers: 10, grossMargin: .60, unitContribution: 200, retentionRate: .4, forecastVisits: 2 });
  assert.equal(r.ctr, .05);
  assert.equal(r.cpc, 10);
  assert.equal(r.cpm, 500);
  assert.equal(r.cr, .2);
  assert.equal(r.cpa, 50);
  assert.equal(r.roas, 3);
  assert.equal(r.romi, .5);
  assert.equal(r.cac, 60);
  assert.equal(r.ltv, 400);
  assert.equal(r.retention, .4);
  assert.equal(r.breakEvenRoas, 1.6667);
  assert.equal(r.breakEvenVisits, 8);
  assert.equal(r.profit, 1000);
  for (const key of ['ctr', 'cpc', 'cpm', 'cr', 'cpa', 'roas', 'romi', 'cac']) assert.equal(calculateMetrics()[key], null);
});

test('advertising impressions have diminishing returns and reject meaningless zero divisors', () => {
  const i = b => saturatedImpressions(b, 8500, 210);
  assert.equal(i(0), 0);
  assert.equal(saturatedImpressions(5, 8500, 0), 0);
  assert.ok(i(10000) - i(5000) < i(5000));
  assert.ok(i(20000) - i(15000) < i(10000) - i(5000));
});

test('decisions reject illegal choices, negative, nonfinite, over-limit, and fractional budget', () => {
  for (const input of [{...good, budget: -1}, {...good, budget: 2.5}, {...good,budget:Infinity},
    {...good,budget:50001}, {...good, audience: 'all'}, {...good, strategy: 'hacked'}]) {
    assert.throws(() => advanceWorld(initialWorld(), input), RangeError);
  }
  assert.throws(() => createMarketingConfig({ grossMargin: 0 }), RangeError);
  assert.throws(() => createMarketingConfig({ dailyCapacity: 3 }), RangeError);
});

test('a sound and a poor strategy visibly diverge; crisis locks risky spend and is recoverable', () => {
  const successful = run(good, 6);
  assert.equal(successful.status, 'won');
  assert.ok(successful.stage > 1);
  assert.ok(successful.visitors > 12);
  assert.equal(successful.forecast.weeks.length, 12);
  assert.ok(successful.forecast.totalProfit > 0);
  assert.deepEqual(successful.progression, CHAPTERS.map(c => c.id));
  assert.throws(() => advanceWorld(successful, good), RangeError);
  const ailing = run(bad, 6);
  assert.ok(ailing.crisis);
  assert.equal(ailing.stage, 1);
  assert.equal(ailing.adLimit, 5000);
  assert.ok(ailing.profit < 0);
  assert.equal(ailing.status, 'active');
  assert.deepEqual(ailing.progression, CHAPTERS.map(c => c.id), 'the crisis path does not skip skills');
  assert.throws(() => advanceWorld(ailing, bad), /5000/);
  const recovered = advanceWorld(ailing, { ...good, strategy: 'recover' });
  assert.equal(recovered.history[0].branch, 'recovery');
  assert.equal(recovered.crisis, false);
  assert.ok(recovered.profit > 0);
});

test('repeat programs, creative testing, competition and delayed SEO each affect results', () => {
  const newWorld = initialWorld();
  const none = advanceWorld(newWorld, { ...good, retention: 'none' });
  const retained = advanceWorld(newWorld, { ...good, retention: 'personal' });
  assert.ok(retained.history[0].metrics.ltv > none.history[0].metrics.ltv);
  assert.ok(retained.history[0].metrics.retentionCosts > none.history[0].metrics.retentionCosts);
  const ab = advanceWorld(newWorld, { ...good, offer: 'combo', strategy: 'experiment' });
  const [a, b] = ab.history[0].metrics.comparison;
  assert.notEqual(a.offer, b.offer);
  assert.ok(Math.abs(a.impressions - b.impressions) <= 1);
  assert.equal(a.cost + b.cost, good.budget);
  assert.equal(a.conversions + b.conversions, ab.history[0].metrics.conversions);
  const seed = advanceWorld(newWorld, { ...good, channel: 'seo' });
  assert.equal(seed.history[0].metrics.impressions, 0);
  assert.equal(seed.seoQueue[0].arrives, 4);
  let mature = seed;
  for (let i = 0; i < 3; i++) mature = advanceWorld(mature, { ...good, budget: 0 });
  assert.ok(mature.history[0].metrics.seoConversions > 0);
  assert.equal(mature.seoQueue.length, 0);
  assert.ok(run(good, 5).history[0].competitiveEvent);
});

test('a matrix of strategies keeps metrics finite, within capacity, and accounting conserved', () => {
  for (const audience of AUDIENCES) for (const channel of CHANNELS) for (const offer of OFFERS) {
    for (const retention of RETENTION) {
      const w = run({ audience, channel, offer, retention, budget: 12000 }, 8);
      for (const { metrics: m } of w.history) {
        assert.ok(m.impressions >= m.clicks && m.clicks >= m.conversions);
        assert.equal(m.visitors, m.conversions + m.organic + m.returning);
        assert.ok(m.visitors <= m.capacity);
        assert.equal(m.profit, m.grossProfit - m.operatingCosts - m.spend - m.retentionCosts);
        assert.ok(Object.values(m).filter(x => typeof x === 'number').every(Number.isFinite));
      }
      assert.ok(w.budget >= 0);
    }
  }
});
