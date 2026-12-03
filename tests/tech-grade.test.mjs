import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gradeTech} from '../packages/tech-grade/index.mjs';

test('valid outcomes are computed for Python, HTML and SQL through the same server adapter', async () => {
  const cases=[
    ['python','totals','def total(price_kopecks, quantity):\n    return price_kopecks * quantity'],
    ['javascript','landing','<article><h2>Чайник</h2><p class="price">1 200 ₽</p><button>Добавить в корзину</button></article>'],
    ['sql','filter',"SELECT id,product_id,quantity FROM orders WHERE status='paid' ORDER BY id"],
  ];
  for (const [track,chapter,code] of cases) {
    const result=await gradeTech(track,chapter,code);
    assert.equal(result.passed,true,track+': '+result.message);
  }
});
test('wrong or oversize answers are rejected without advancing or revealing expected cases', async () => {
  assert.equal((await gradeTech('python','totals','def total(price_kopecks, quantity):\n    return 25100')).passed,false);
  assert.equal((await gradeTech('javascript','landing','<h2>Чайник</h2>')).passed,false);
  assert.equal((await gradeTech('sql','filter','SELECT id, product_id, quantity FROM orders ORDER BY id')).passed,false);
  assert.equal((await gradeTech('sql','filter','x'.repeat(4001))).passed,false);
});
