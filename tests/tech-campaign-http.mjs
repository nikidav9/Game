/** Run against a disposable local API and database, never against a live deployment. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {marketingWorlds} from '../content/marketing-worlds.mjs';
const origin=process.env.SKILLTOOLS_TEST_API;
if(!origin||!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw new Error('Set SKILLTOOLS_TEST_API to a disposable local API');
const password='SkillTools e2e test password 2026';
const email=`e2e-${randomUUID()}@example.test`;
let cookie='';
async function req(path,method='GET',body,expected=200){
  const res=await fetch(origin+'/api/v1'+path,{method,headers:{Origin:origin,Cookie:cookie,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  const headers=res.headers.getSetCookie();
  if(headers.length)cookie=headers[0].split(';')[0];
  const data=res.status===204?null:await res.json();
  assert.equal(res.status,expected,method+' '+path+' '+JSON.stringify(data));
  return data;
}
const lab={
  python:[
    ['guard','def total(p, q):\n    return p * q'],
    ['deduplicate','def unique_orders(events):\n    result = []\n    for value in events:\n        if value not in result:\n            result.append(value)\n    return result'],
    ['boundary',"def delivery_state(provider_result):\n    if provider_result['status'] >= 500:\n        return 'retry'\n    return 'scheduled'"],
    ['regression','def remaining_count(total, returned):\n    return max(0, total - returned)'],
    ['index','def index_orders(order_ids):\n    return {value: i for i, value in enumerate(order_ids)}'],
    ['canary'],
  ],
  javascript:[
    ['responsive','<article><h2>Чайник</h2><p class="price">1 900 ₽</p><button>Заказать</button></article>'],
    ['render',"const add = document.querySelector('#add');const count=document.getElementById('count');let n=Number(count.textContent);add.addEventListener('click',()=>{n++;count.textContent=String(n);});"],
    ['inline','<form><label for="addr">Адрес доставки</label><p id="help">Укажи улицу и дом</p><input name="address" id="addr" required aria-describedby="help"><button type="submit">Заказать</button></form>'],
    ['async',"async function getStock(productId,api){try { const response=await api(productId);return response.remaining; } catch { return 'retry'; }}"],
    ['test'],
  ],
  sql:[
    ['paid',"SELECT id,product_id,quantity FROM orders WHERE status='paid' ORDER BY id"],
    ['group',"SELECT o.product_id,SUM(o.quantity) AS units,SUM(o.quantity*p.price) AS revenue FROM orders o JOIN products p ON p.id=o.product_id WHERE o.status='paid' GROUP BY o.product_id"],
    ['margin',`WITH r AS (SELECT order_id,SUM(quantity) AS returned FROM returns GROUP BY order_id), a AS (SELECT product_id,SUM(spend) AS spend FROM ads GROUP BY product_id), s AS (
    SELECT o.product_id,SUM(o.quantity*p.price) AS revenue,SUM(COALESCE(r.returned,0)*p.price) AS refunds,SUM((o.quantity-COALESCE(r.returned,0))*p.cost) AS cost
    FROM orders o JOIN products p ON p.id=o.product_id LEFT JOIN r ON r.order_id=o.id WHERE o.status='paid' GROUP BY o.product_id)
    SELECT s.product_id,s.revenue,s.refunds,s.cost,COALESCE(a.spend,0) AS ad_spend,s.revenue-s.refunds-s.cost-COALESCE(a.spend,0) AS contribution FROM s LEFT JOIN a ON a.product_id=s.product_id`],
    ['cohorts'],
    ['p2'],
  ],
};
await req('/auth/register','POST',{email,password},201);
const initialCafe=await req('/worlds','POST',{trackId:'marketing',profile:{name:'Тест Зерно'}},201);
await req('/worlds','POST',{trackId:'mobile-app',profile:{name:'Ранний старт'}},403);
const ids=[];
for(const [trackId,steps] of Object.entries(lab)){
  let w=await req('/worlds','POST',{trackId,profile:{name:'Испытатель'}},201);
  assert.equal(w.state.trackId,trackId);
  ids.push(w.id);
  for(const [optionId,source] of steps){
    const expectedVersion=w.version;
    const idempotencyKey=randomUUID();
    const body={expectedVersion,idempotencyKey,decision:{optionId,...(source?{source}:{})}};
    w=await req('/worlds/'+w.id+'/advance','POST',body);
    assert.equal(w.version,expectedVersion+1);
    if(source){
      assert.equal(w.state.history[0].grade.passed,true);
      assert.ok(!JSON.stringify(w).includes(JSON.stringify(source).slice(1,-1)));
    }
  }
  assert.equal(w.state.status,'complete');
  assert.equal(w.state.period,steps.length);
  console.log('PASS',trackId,steps.length+' chapters with current isolated validators');
}
let cafe=await req('/worlds/'+initialCafe.id);
assert.equal(cafe.state.week,0);
for(let week=0;week<6;week++){
  cafe=await req('/worlds/'+cafe.id+'/advance','POST',{expectedVersion:cafe.version,idempotencyKey:randomUUID(),
    decision:{audience:'neighbors',channel:'local',offer:'quality',budget:3500,retention:'loyalty',strategy:'balanced'}});
}
assert.equal(cafe.state.week,6);
assert.equal(cafe.state.status,'won');
assert.ok(cafe.state.chapter>=5,'cafe unlock chapter');
for(const [trackId,track] of Object.entries(marketingWorlds)){
  let w=await req('/worlds','POST',{trackId,profile:{name:'Маркетолог'}},201);
  assert.equal(w.state.trackId,trackId);
  ids.push(w.id);
  for(const [index,chapter] of track.chapters.entries()){
    const body={expectedVersion:w.version,idempotencyKey:randomUUID(),decision:{optionId:chapter.choices[0].id}};
    w=await req('/worlds/'+w.id+'/advance','POST',body);
    assert.equal(w.state.period,index+1);
  }
  assert.equal(w.state.status,'complete');
  assert.equal(w.state.period,track.chapters.length);
  console.log('PASS',trackId,track.chapters.length+' supplemental marketing chapters');
}
await req('/auth/logout','POST',undefined,204);
await req('/auth/login','POST',{email,password});
const worlds=await req('/worlds');
assert.equal(worlds.length,1+ids.length);
for(const id of ids)assert.equal(worlds.find(w=>w.id===id).state.status,'complete');
assert.equal(worlds.find(w=>w.id===initialCafe.id).state.week,6);
console.log('PASS all nine worlds independent after logout/login, advanced worlds unlocked by café progress');
