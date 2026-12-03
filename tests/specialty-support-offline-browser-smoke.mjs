import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makePool} from '../apps/api/src/store.mjs';

const db=process.env.TEST_DATABASE_URL;
if(!db)throw new Error('Use TEST_DATABASE_URL for a disposable PostgreSQL SkillTools database only.');
const driver=process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const base=process.env.SKILLTOOLS_BASE_URL??'http://localhost:4173';
const pool=makePool(db);
const suffix=randomUUID();
const playerMail='specialty-'+suffix+'@example.test';
const staffMail='support-'+suffix+'@example.test';
const password='SkillTools QA #'+suffix;
const hero='Частный герой QA';
const subject='Синтетическое обращение '+suffix.slice(0,8);
const playerMsg='Это учебное обращение. Вопрос о показателях симуляции.';
const reply='Объяснение из служебного кабинета: сравни два спринта.';
const phrase='Секрет локальной копии QA 2026';
const note='Черновик только на устройстве QA '+suffix.slice(0,8);
const privatePanel='main section[aria-label="Мои обращения"]';
const staffPanel='main section[aria-label="Служебные обращения"]';
const offlinePanel='main section[aria-label="Локальная копия мира"]';
const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const maxWait=12000, contexts=[], uncaught=[];
async function openPage() {
  const context=await browser.createBrowserContext();contexts.push(context);
  const page=await context.newPage();page.on('pageerror',err=>uncaught.push(String(err)));
  await page.setViewport({width:1440,height:1000});
  await page.goto(base,{waitUntil:'networkidle0'});
  return page;
}
async function button(page,label,region='body',cardTitle=null) {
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
async function text(page,query,part,{exact=false}={}) {
  await page.waitForFunction((q,t,exact)=>[...document.querySelectorAll(q)].some(el=>{
    const current=el.textContent?.trim().replace(/\s+/gu,' ')??'';
    return exact?current===t:current.includes(t);
  }),{timeout:maxWait},query,part,exact).catch(e=>{throw new Error('Missing: '+query+' → '+part,{cause:e});});
}
async function signup(page,address){
  await button(page,'Начать приключение','main');
  await page.type('dialog[open] input[name=email]',address);
  await page.type('dialog[open] input[name=password]',password);
  await button(page,'Зарегистрироваться','dialog[open]');
  await page.waitForSelector('dialog[open]',{hidden:true,timeout:maxWait});
}
async function api(page,path) {
  return page.evaluate(async path=>{
    const response=await fetch('/api/v1'+path,{credentials:'include'});
    return {status:response.status,data:await response.json()};
  },path);
}
async function noOverflow(page) {
  const widths=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  assert.ok(Math.max(...widths.slice(1))<=widths[0]+1,'Horizontal overflow: '+widths.join(' / '));
}
async function unlock(page,pass){
  await page.type(offlinePanel+' input[type=password]',pass);
  await button(page,'Открыть копию',offlinePanel);
}
async function encryptedRecord(page) {
  return page.evaluate(()=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('skilltools-offline-world-copy',1);
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const store=request.result.transaction('encrypted').objectStore('encrypted');
      const read=store.get('latest');
      read.onerror=()=>reject(read.error);
      read.onsuccess=()=>{
        request.result.close();
        const value=read.result;
        if(!value){resolve(null);return;}
        resolve({keys:Object.keys(value).sort(),iv:[...value.iv],salt:[...value.salt],bytes:[...new Uint8Array(value.data)]});
      };
    };
  }));
}
try {
  const player=await openPage();
  await signup(player,playerMail);
  await text(player,'main h1','Выбери профессию',{exact:true});
  await player.type('main input[type=search]','DevOps');
  await button(player,'Выбрать профессию','main','DevOps-инженер');
  await button(player,'Выбрать вакансию','main');
  await text(player,'main h1','Создай своего героя',{exact:true});
  await player.type('main form input[required]:not([type=radio])',hero);
  await button(player,'Начать работу','main');
  await text(player,'main h1','Сервис «Маяк»',{exact:true});
  await text(player,'main h2','Сервис отвечает с ошибками',{exact:true});
  await text(player,'main .week-badge','Спринт 0',{exact:true});
  const [before]=(await api(player,'/worlds')).data;
  assert.equal(before.state.trackId,'devops');
  assert.equal(before.profile.name,hero);
  await player.click('main input[name=tech-option][value=triage-measure]');
  await button(player,'Применить решение','main');
  await text(player,'main .week-badge','Спринт 1',{exact:true});
  await text(player,'main h2','Итоги: спринт 1',{exact:true});
  const [confirmed]=(await api(player,'/worlds')).data;
  assert.ok(confirmed.state.metrics.latencyMs<before.state.metrics.latencyMs);
  assert.notDeepEqual(confirmed.state.metrics,before.state.metrics);
  assert.equal(confirmed.version,1);
  console.log('PASS specialty DevOps career by player avatar and catalog; first decision visibly changed confirmed metrics');

  await button(player,'♙ Профиль','.topbar');
  await button(player,'Поддержка и уведомления','main');
  await text(player,privatePanel+' h2','Поддержка SkillTools',{exact:true});
  await player.click(privatePanel+' details summary');
  await player.type('input[name=support-subject]',subject);
  await player.type('textarea[name=support-message]',playerMsg);
  await button(player,'Создать обращение',privatePanel);
  await text(player,privatePanel+' [role=status]','Обращение создано.');
  const room=(await api(player,'/support/cases')).data.cases.find(x=>x.subject===subject);
  assert.ok(room);
  assert.equal((await api(player,'/support/inbox')).status,403);

  const staff=await openPage();
  await signup(staff,staffMail);
  const granted=await pool.query("UPDATE skilltools_users SET role='support' WHERE email=$1",[staffMail]);
  assert.equal(granted.rowCount,1,'Role is seeded in isolated test DB, no production role changed');
  await button(staff,'Настройки','.topbar');
  await text(staff,staffPanel+' h2','Входящие обращения',{exact:true});
  await text(staff,staffPanel+' li',subject);
  await button(staff,'Открыть',staffPanel);
  await text(staff,staffPanel+' li',playerMsg);
  await staff.type(staffPanel+' textarea[name=support-reply]',reply);
  await button(staff,'Добавить ответ',staffPanel);
  await text(staff,staffPanel+' [role=status]','Ответ добавлен');
  await staff.select(staffPanel+' article select','resolved');
  await button(staff,'Сохранить статус',staffPanel);
  await text(staff,staffPanel+' article strong','Решено',{exact:true});

  await button(player,'Обновить список',privatePanel);
  await text(player,'main section[aria-label="Уведомления SkillTools"] .week-badge','Непрочитанных: ');
  await button(player,'Открыть обращение','main section[aria-label="Уведомления SkillTools"]');
  await text(player,privatePanel+' article li',reply);
  await text(player,privatePanel+' article strong','Решено',{exact:true});
  assert.equal((await api(player,'/support/cases/'+room.id)).status,200);
  assert.equal((await api(staff,'/support/cases/'+room.id)).status,404,'Staff cannot read another account through the player route');
  console.log('PASS player creates support ticket from profile; authorized staff replies/resolves; player sees in-app notification and reply');

  await button(player,'⚔ Мой мир','.topbar');
  await text(player,'main h1','Сервис «Маяк»',{exact:true});
  await player.setViewport({width:360,height:780,isMobile:true,hasTouch:true});
  await text(player,'main .week-badge','Спринт 1',{exact:true});
  await player.waitForFunction(()=>!!navigator.serviceWorker?.controller,{timeout:maxWait});
  await button(player,'Сохранить локальную копию',offlinePanel);
  await player.type(offlinePanel+' input[type=password]',phrase);
  await button(player,'Зашифровать и сохранить',offlinePanel);
  await text(player,offlinePanel+' [role=status]','Копия сохранена только в этом браузере.');
  const sealed=await encryptedRecord(player);
  assert.deepEqual(sealed.keys,['data','iv','salt','v']);
  assert.equal(sealed.iv.length,12);
  assert.equal(sealed.salt.length,16);
  assert.ok(sealed.bytes.length>16);
  const plaintext=new TextDecoder().decode(new Uint8Array(sealed.bytes));
  assert.ok(!plaintext.includes(hero)&&!plaintext.includes(playerMail)&&!plaintext.includes(phrase));
  await noOverflow(player);

  const privateRequests=[];
  player.on('request',req=>{
    if(/\/api\/v1\/(?:me(?:\/|$)|worlds(?:\/|$)|support(?:\/|$)|notifications(?:\/|$))/u.test(req.url()))
      privateRequests.push(req.url());
  });
  await player.setOfflineMode(true);
  await player.waitForFunction(()=>!navigator.onLine);
  const reloaded=await player.reload({waitUntil:'networkidle0'});
  assert.equal(reloaded?.fromServiceWorker(),true,'Offline hard reload must be served by service worker');
  await text(player,offlinePanel+' h2','Локальная копия мира',{exact:true});
  assert.equal(privateRequests.length,0,'Reload did not query private routes when offline');
  await button(player,'Открыть локальную копию',offlinePanel);
  await unlock(player,'Неверная кодовая фраза 2026');
  await text(player,offlinePanel+' [role=alert]','Не удалось открыть:');
  assert.equal(await player.$(offlinePanel+' textarea'),null);
  await unlock(player,phrase);
  await text(player,offlinePanel+' p','игровой период 1. Снимок версии 1');
  await text(player,offlinePanel+' dt','Задержка',{exact:true});
  await player.type(offlinePanel+' textarea',note);
  await button(player,'Сохранить заметку',offlinePanel);
  await text(player,offlinePanel+' [role=status]','Заметка сохранена в локальной копии.');
  const resealed=await encryptedRecord(player);
  assert.notDeepEqual(resealed.iv,sealed.iv,'Saving note generates a fresh nonce');
  assert.ok(!new TextDecoder().decode(new Uint8Array(resealed.bytes)).includes(note));
  await player.reload({waitUntil:'networkidle0'});
  await button(player,'Открыть локальную копию',offlinePanel);
  await unlock(player,phrase);
  await player.waitForFunction((selector,expected)=>document.querySelector(selector)?.value===expected,{},offlinePanel+' textarea',note);
  await noOverflow(player);
  assert.equal(privateRequests.length,0);
  const cachePaths=await player.evaluate(async()=>{
    const names=await caches.keys();
    return (await Promise.all(names.map(async n=>(await (await caches.open(n)).keys()).map(r=>new URL(r.url).pathname)))).flat();
  });
  assert.ok(cachePaths.includes('/index.html'),'Only public shell is cached');
  assert.ok(cachePaths.every(path=>!path.startsWith('/api/')),'CacheStorage contains no private API');
  await player.setOfflineMode(false);
  await text(player,'main .week-badge','Спринт 1',{exact:true});
  const unchanged=(await api(player,'/worlds/'+confirmed.id)).data;
  assert.equal(unchanged.version,1);
  assert.deepEqual(unchanged.state,confirmed.state);
  assert.ok(!JSON.stringify(unchanged).includes(note));
  assert.deepEqual(uncaught,[]);
  console.log('PASS encrypted world summary survives hard offline reload on 360 px; wrong phrase denied; offline note remains encrypted and local; no API cache/server progress');
} finally {
  for(const context of contexts)await context.close();
  await browser.close();
  await pool.query('DELETE FROM skilltools_users WHERE email=ANY($1)',[[playerMail,staffMail]]);
  await pool.end();
}
