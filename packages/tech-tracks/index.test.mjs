import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {advanceTechWorld,createTechWorld,summarizeSqlDataset} from './index.mjs';
import {sqlSchema,sqlSeedStatements} from './sql-fixture.mjs';
import {techTracks} from '../../content/tech-tracks.mjs';

function run(track, options) {
  return options.reduce((state,optionId)=>advanceTechWorld(state,{optionId}),createTechWorld(track));
}

test('Each career uses its own content, clocks, decisions and professional measurements', () => {
  const opening = [createTechWorld('python'),createTechWorld('javascript'),createTechWorld('sql')];
  for (const world of opening) {
    assert.equal(world.period,0);
    assert.equal(world.chapter,1);
    assert.deepEqual(world.history,[]);
    const chapter = techTracks[world.trackId].chapters[0];
    const decision = {optionId:chapter.choices[0].id};
    const next = advanceTechWorld(world,decision);
    assert.equal(next.period,1);
    assert.equal(world.period,0);
    assert.deepEqual(next,advanceTechWorld(JSON.parse(JSON.stringify(world)),decision));
    assert.throws(()=>advanceTechWorld(world,{optionId:'unknown'}), /недоступно/);
  }
  assert.equal(new Set(opening.map(w => Object.keys(w.metrics).join(','))).size,3);
  assert.throws(()=>createTechWorld('constructor'),/не найдена/);
});

test('Stable Python release grows, but shipping too many unresolved bugs rolls back', () => {
  const good = run('python',['guard','deduplicate','boundary','regression','index','all']);
  const bad = run('python',['manual','batch','feature','hotfix','paginate','all']);
  assert.equal(good.history[0].outcome,'released');
  assert.equal(bad.history[0].outcome,'rollback');
  assert.equal(bad.metrics.rolledBack,true);
  assert.ok(good.metrics.users > bad.metrics.users);
  assert.ok(good.metrics.latencyMs < bad.metrics.latencyMs);
  assert.throws(()=>advanceTechWorld(good,{optionId:'all'}), /Невозможно/);
});

test('JavaScript project can be accepted or sent back based on usability and defects', () => {
  const good = run('javascript',['responsive','render','inline','async','test']);
  const bad = run('javascript',['visual','navigate','manual','cache','polish']);
  assert.equal(good.history[0].outcome,'accepted');
  assert.equal(bad.history[0].outcome,'revision');
  assert.ok(good.metrics.mobileConversion > bad.metrics.mobileConversion);
  assert.ok(good.metrics.manualTickets < bad.metrics.manualTickets);
});

test('SQL fixture supports real SELECT/JOIN and agrees with independent JS aggregation', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(sqlSchema);
    for (const row of sqlSeedStatements()) {
      const insert = db.prepare(row.sql);
      for (const params of row.parameters) insert.run(...params);
    }
    const rows = db.prepare(`
      WITH ref AS (SELECT order_id, SUM(quantity) AS returned FROM returns GROUP BY order_id),
      volumes AS (SELECT product_id, SUM(o.quantity - COALESCE(ref.returned,0)) AS net_units
         FROM orders o LEFT JOIN ref ON ref.order_id=o.id WHERE o.status='paid' GROUP BY product_id),
      promo AS (SELECT product_id,SUM(spend) AS spend FROM ads GROUP BY product_id)
      SELECT p.id AS product_id, v.net_units*(p.price - p.cost) - promo.spend AS contribution
      FROM products p JOIN volumes v ON p.id=v.product_id JOIN promo ON p.id=promo.product_id
      ORDER BY p.id;`).all();
    assert.deepEqual(rows.map(row=>[row.product_id,row.contribution]),summarizeSqlDataset().map(row=>[row.productId,row.contribution]));
    assert.equal(rows[1].contribution,-550);
  } finally {db.close();}
});

test('SQL player with enough evidence can reduce losses without inflating sales', () => {
  const base = createTechWorld('sql');
  const good = run('sql',['paid','group','margin','cohorts','p2']);
  const wrong = run('sql',['paid','group','margin','cohorts','p1']);
  const weak = run('sql',['all','counts','revenue','combine','p2']);
  assert.equal(good.history[0].outcome,'improved');
  assert.ok(good.metrics.contribution > base.metrics.contribution);
  assert.ok(good.metrics.revenue < base.metrics.revenue);
  assert.equal(wrong.history[0].outcome,'review');
  assert.ok(wrong.metrics.contribution < base.metrics.contribution);
  assert.equal(weak.history[0].outcome,'review');
  assert.ok(weak.metrics.confidence < 60);
});
