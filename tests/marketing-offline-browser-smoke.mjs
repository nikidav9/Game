import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const driver=process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const base=process.env.SKILLTOOLS_BASE_URL??'http://localhost:5173';
const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const email='offline-smoke-'+randomUUID()+'@example.test';
const password='SkillTools QA #'+randomUUID();
const maxWait=12000;
const context=await browser.createBrowserContext();
const page=await context.newPage();
const uncaught=[], requests=[];
page.on('pageerror',err=>uncaught.push(String(err)));
page.on('request',req=>{
  if(req.method()==='POST'&&/\/worlds\/[^/]+\/advance$/u.test(req.url())) requests.push(req);
});
async function button(label,region='body',cardTitle=null) {
  const match=await page.waitForFunction((label,region,cardTitle)=>{
    const normalize=s=>s.trim().replace(/\s+/gu,' ');
    const scope=document.querySelector(region);
    const card=cardTitle?[...(scope?.querySelectorAll('article.job-card')??[])]
      .find(el=>normalize(el.querySelector('h2,h3')?.textContent??'')===cardTitle):scope;
    return [...(card?.querySelectorAll('button')??[])].find(el=>
      el.getClientRects().length&&!el.disabled&&(normalize(el.textContent??'')===label||el.getAttribute('aria-label')===label));
  },{timeout:maxWait},label,region,cardTitle).catch(e=>{throw new Error('Button unavailable: '+label,{cause:e});});
  await match.asElement().click();await match.dispose();
}
async function text(query,part,{exact=false}={}) {
  await page.waitForFunction((q,t,exact)=>[...document.querySelectorAll(q)].some(el=>{
    const current=el.textContent?.trim().replace(/\s+/gu,' ')??'';
    return exact?current===t:current.includes(t);
  }),{timeout:maxWait},query,part,exact).catch(e=>{throw new Error('Missing: '+query+' → '+part,{cause:e});});
}
async function readWorlds() {
  return page.evaluate(async () => {
    const response=await fetch('/api/v1/worlds',{credentials:'include'});
    if(!response.ok) throw new Error('List worlds: '+response.status);
    const value=await response.json();
    return Array.isArray(value)?value:value.worlds;
  });
}
async function week(index) {
  await text('main .world-hero .week-badge','Неделя '+index,{exact:true});
}
try {
  await page.setViewport({width:1440,height:1000});
  await page.goto(base,{waitUntil:'networkidle0'});
  await button('Начать приключение','main');
  await page.type('dialog[open] input[name=email]',email);
  await page.type('dialog[open] input[name=password]',password);
  await button('Зарегистрироваться','dialog[open]');
  await page.waitForSelector('dialog[open]',{hidden:true,timeout:maxWait});
  await text('main h1','Выбери профессию',{exact:true});
  await button('Выбрать профессию','main','Интернет-маркетолог');
  await text('main h1','Учебные вакансии',{exact:true});
  const locked=await page.$$eval('main article.job-card',cards=>{
    const card=cards.find(el=>el.querySelector('h3')?.textContent?.trim()==='Маркетолог мобильного приложения');
    return [card?.querySelector('button')?.disabled,card?.querySelector('.notice')?.textContent?.trim()];
  });
  assert.equal(locked[0],true);
  assert.match(locked[1]??'',/после четырёх недель/);
  const forced=await page.evaluate(async()=>{
    const r=await fetch('/api/v1/worlds',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({trackId:'mobile-app',profile:{name:'Без допуска',profession:'marketing',campaign:'mobile-app'}})});
    return r.status;
  });
  assert.equal(forced,403,'The advanced prerequisite is enforced on the API, not only UI');
  await button('Выбрать вакансию','main','Стажёр рекламного агентства');
  await text('main h1','Создай своего героя',{exact:true});
  await page.type('main form input[required]:not([type=radio])','Виктор QA');
  await button('Начать работу','main');
  await text('main h1','Бюро «Сигнал»',{exact:true});
  await text('main h2','Что значит «успешная реклама»',{exact:true});
  await week(0);
  const [before]=await readWorlds();
  assert.equal(before.state.trackId,'agency');
  assert.equal(before.version,0);
  await page.click('[name=tech-option][value=sales-goal]');
  await button('Применить решение','main');
  await week(1);
  await text('main h2','Итоги: неделя 1',{exact:true});
  const [online]=await readWorlds();
  assert.equal(online.version,1);
  assert.notDeepEqual(online.state.metrics,before.state.metrics);
  assert.ok(online.state.metrics.verifiedSales>0);
  assert.equal(online.state.history.length,1);
  assert.equal(requests.length,1);
  console.log('PASS supplemental marketing agency: novice advanced role locked on UI + API, decision really changed world metrics');

  await page.setOfflineMode(true);
  await page.waitForFunction(()=>navigator.onLine===false,{},null);
  await page.click('[name=tech-option][value=reconcile]');
  await button('Применить решение','main');
  await text('main h2','Локальные ходы',{exact:true});
  await text('main [role=status]','Мир пока не изменился');
  await week(1);
  assert.equal(requests.length,1,'Attempt should not hit the server while offline');
  await page.setOfflineMode(false);
  await page.waitForFunction(()=>navigator.onLine===true);
  assert.equal((await readWorlds())[0].version,1,'Reconnection must not auto-submit');
  assert.equal(requests.length,1);
  await page.reload({waitUntil:'networkidle0'});
  await week(1);
  await text('main h2','Локальные ходы',{exact:true});
  assert.equal((await readWorlds())[0].version,1,'Reload while online still requires explicit confirmation');
  assert.equal(requests.length,1);
  await button('Отправить ход','main section[aria-label="Локальные ходы"]');
  await week(2);
  await text('main h2','Итоги: неделя 2',{exact:true});
  await page.waitForSelector('main section[aria-label="Локальные ходы"]',{hidden:true,timeout:maxWait});
  const [synced]=await readWorlds();
  assert.equal(synced.version,2);
  assert.equal(synced.state.history.length,2);
  assert.equal(requests.length,2,'Only explicit sync sends one additional request');
  await page.setViewport({width:360,height:800});
  await button('Поставить кампанию на паузу','main');
  await text('main h2','Мир на паузе',{exact:true});
  await week(2);
  const [paused]=await readWorlds();
  assert.equal(paused.paused,true);
  assert.equal(paused.version,3);
  assert.deepEqual(paused.state,synced.state);
  await page.reload({waitUntil:'networkidle0'});
  await text('main h2','Мир на паузе',{exact:true});
  await week(2);
  await page.waitForSelector('main [name=tech-option]');
  await page.click('main [name=tech-option]');
  assert.equal(await page.$$eval('main button',buttons=>buttons.find(button=>button.type==='submit'&&button.textContent?.includes('Применить решение'))?.disabled),true);
  assert.equal(requests.length,2,'Pausing and reloading must not submit a move');
  await button('Возобновить кампанию','main');
  await text('main h2','Управление кампанией',{exact:true});
  const [resumed]=await readWorlds();
  assert.equal(resumed.paused,false);
  assert.equal(resumed.version,4);
  assert.deepEqual(resumed.state,synced.state);
  await button('Применить решение','main');
  await week(3);
  assert.equal(requests.length,3,'Only a new explicit decision advances the resumed campaign');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'360px pause UI must not overflow');
  assert.deepEqual(uncaught,[]);
  console.log('PASS offline queue: no advance offline, reconnect/reload retained queue without auto-submit, explicit sync committed exactly once');
  console.log('PASS mobile world pause: persists across reload, preserves exact progress, disables turn, resume + explicit new turn advances');
} finally {
  await context.close();
  await browser.close();
}
