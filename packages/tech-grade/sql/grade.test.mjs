import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeSql} from './index.mjs';

const filter = "SELECT id, product_id, quantity FROM orders WHERE status='paid' ORDER BY id;";
const category = `select o.product_id, sum(o.quantity) as units, sum(o.quantity * p.price) as revenue
  from orders o join products p on p.id=o.product_id
  where o.status='paid' group by o.product_id;`;
const margins = `WITH returned AS (
  SELECT order_id,SUM(quantity) AS returned FROM returns GROUP BY order_id
), spending AS (
  SELECT product_id,SUM(spend) AS spend FROM ads GROUP BY product_id
), sales AS (
  SELECT o.product_id, SUM(o.quantity*p.price) AS revenue,
         SUM(COALESCE(r.returned,0)*p.price) AS refunds,
         SUM((o.quantity-COALESCE(r.returned,0))*p.cost) AS cost
  FROM orders o JOIN products p ON p.id=o.product_id
  LEFT JOIN returned r ON r.order_id=o.id
  WHERE o.status='paid' GROUP BY o.product_id
)
SELECT s.product_id,s.revenue,s.refunds,s.cost,COALESCE(a.spend,0) AS ad_spend,
       s.revenue-s.refunds-s.cost-COALESCE(a.spend,0) AS contribution
FROM sales s LEFT JOIN spending a ON a.product_id=s.product_id;`;

for (const [chapter,source] of Object.entries({filter,category,margins})) {
  test(chapter+' evaluates a real query on three datasets', async () => {
    const result = await gradeSql(chapter,source);
    assert.equal(result.passed,true,result.message);
    assert.ok(result.preview.rows.length>0);
    assert.equal(result.preview.rows.some(row=>['x','a','q1'].includes(row[0])),false);
  });
}
test('sorted insertion in public fixture cannot substitute ORDER BY',async()=>{
  const result=await gradeSql('filter',filter.replace(' ORDER BY id',''));
  assert.equal(result.passed,false);
  assert.match(result.message,/другом наборе/);
});
test('incorrect alias and incorrect business result both fail',async()=>{
  assert.match((await gradeSql('category',category.replace('AS units','AS sold').replace('as units','as sold'))).message,/псевдонимы/);
  assert.equal((await gradeSql('filter',filter.replace(" WHERE status='paid'",''))).passed,false);
});
test('checks blank input, size, malformed grammar and single query envelope',async()=>{
  assert.equal((await gradeSql('filter',' ')).passed,false);
  assert.equal((await gradeSql('filter',' '.repeat(8001)+filter)).passed,false);
  assert.equal((await gradeSql('filter','SELECT id FROM')).passed,false);
  assert.equal((await gradeSql('filter',filter+' SELECT 1;')).passed,false);
  assert.equal((await gradeSql('cohort',filter)).passed,false);
  assert.equal((await gradeSql('filter','-- Intro\n'+filter+' -- done')).passed,true);
});
test('row limit rejects accidental oversized result',async()=>{
  const result=await gradeSql('filter','SELECT a.id,a.product_id,a.quantity FROM orders a, orders b, orders c');
  assert.equal(result.passed,false);
  assert.match(result.message,/слишком большой/);
});
