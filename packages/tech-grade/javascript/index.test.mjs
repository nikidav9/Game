import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeJavaScript as grade } from './index.mjs';

const landing='<article><h2>Чайник</h2><p class="price">1 900 ₽</p><button>Заказать</button></article>';
const checkout='<form><label for="addr">Адрес доставки</label><p id="help">Укажи улицу и дом</p><input name="address" id="addr" required aria-describedby="help"><button type="submit">Заказать</button></form>';
const cart="const add = document.querySelector('#add');const count=document.getElementById('count');let n=Number(count.textContent);add.addEventListener('click',()=>{n++;count.textContent=String(n);});";
const inventory="async function getStock(productId,api){try { const response=await api(productId);return response.remaining; } catch { return 'retry'; }}";

test('landing yields a structured data preview',async()=>{
  assert.deepEqual((await grade('landing',landing)).preview,{kind:'landing',title:'Чайник',price:'1 900 ₽',button:'Заказать'});
  assert.equal((await grade('landing',landing.replace('1 900 ₽',''))).passed,false);
  assert.equal((await grade('landing',landing.replace('<h2>','<header>'))).passed,false);
});
test('checkout proves required address, connected label and help',async()=>{
  assert.deepEqual((await grade('checkout',checkout)).preview,
    {kind:'checkout',label:'Адрес доставки',help:'Укажи улицу и дом',button:'Заказать'});
  for(const key of [' required',' for="addr"',' aria-describedby="help"']) assert.equal((await grade('checkout',checkout.replace(key,''))).passed,false);
  assert.equal((await grade('checkout',checkout.replace('required','type="hidden" required'))).passed,false);
});
test('cart exercises real handler state and varies the initial value',async()=>{
  assert.deepEqual((await grade('cart',cart)).preview,{kind:'cart',count:2,clicks:2});
  assert.equal((await grade('cart',cart.replace('Number(count.textContent)','0'))).passed,false);
  assert.equal((await grade('cart',cart.replace('n++;','n+=2;'))).passed,false);
  assert.equal((await grade('cart',"document.querySelector('#count').textContent='2';")).passed,false);
});
test('inventory read-only model covers products, zero stock, and error',async()=>{
  assert.deepEqual((await grade('inventory',inventory)).preview,{kind:'inventory',count:5,error:'retry'});
  for(const x of [inventory.replace('return response.remaining','return 5'),inventory.replace("'retry'",'0'),inventory.replace('api(productId)','api("p1")')]) assert.equal((await grade('inventory',x)).passed,false);
});
test('unsupported syntax and excessive lengths receive bounded feedback',async()=>{
  assert.equal((await grade('cart',cart+'\n'.repeat(4100))).passed,false);
  assert.equal((await grade('landing',landing+'\n'.repeat(4100))).passed,false);
  assert.equal((await grade('cart','let i=0; while(i<2) i++;')).passed,false);
  assert.equal((await grade('cart','function recurse(){ return recurse(); } recurse();')).passed,false);
  assert.equal((await grade('cart','let sequence='+Array(50).fill('1').join('+')+';')).passed,false);
});
