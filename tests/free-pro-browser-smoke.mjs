import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const driver=process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const base=process.env.SKILLTOOLS_BASE_URL??'http://localhost:5173';
const sameOrigin=new URL(base).origin;
const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const email='free-pro-'+randomUUID()+'@example.test';
const other='free-pro-other-'+randomUUID()+'@example.test';
const password='SkillTools QA #'+randomUUID();
const maxWait=12000, contexts=[], uncaught=[], outbound=[], providerRoutes=[], activationPosts=[];
const plan='main section[aria-label="Бесплатный доступ к мастерским Pro"]';
const workshop='main #pro-workshops';
const stage='Сравни только дозревшие когорты';
const cohort='Когорты, окупаемость и резерв';
const taskId='pro-cohort-maturity';

async function openPage(width=1440) {
  const context=await browser.createBrowserContext();contexts.push(context);
  const page=await context.newPage();page.on('pageerror',err=>uncaught.push(String(err)));
  page.on('request',req=>{
    const url=new URL(req.url());
    if(/^https?:$/u.test(url.protocol)&&url.origin!==sameOrigin)outbound.push(url.origin+url.pathname);
    if(/(^|\/)(?:stripe|paypal|yookassa|checkout|payments?)(\/|$)/iu.test(url.pathname))providerRoutes.push(url.pathname);
    if(req.method()==='POST'&&url.pathname==='/api/v1/me/entitlements/pro-preview')activationPosts.push(page);
  });
  await page.setViewport({width,height:width===360?780:1000,isMobile:width===360,hasTouch:width===360});
  await page.goto(base,{waitUntil:'networkidle0'});
  return page;
}
async function button(page,label,region='body') {
  const match=await page.waitForFunction((label,region)=>{
    const normalize=s=>s.trim().replace(/\s+/gu,' ');
    return [...(document.querySelector(region)?.querySelectorAll('button')??[])].find(el=>
      el.getClientRects().length&&!el.disabled&&(normalize(el.textContent??'')===label||el.getAttribute('aria-label')===label));
  },{timeout:maxWait},label,region).catch(e=>{throw new Error('Button unavailable: '+label,{cause:e});});
  await match.asElement().click();await match.dispose();
}
async function text(page,query,part,{exact=false}={}) {
  await page.waitForFunction((q,t,exact)=>[...document.querySelectorAll(q)].some(el=>{
    const current=el.textContent?.trim().replace(/\s+/gu,' ')??'';
    return exact?current===t:current.includes(t);
  }),{timeout:maxWait},query,part,exact).catch(e=>{throw new Error('Missing: '+query+' → '+part,{cause:e});});
}
async function credentials(page,address,kind){
  await page.type('dialog[open] input[name=email]',address);
  await page.type('dialog[open] input[name=password]',password);
  await button(page,kind==='register'?'Зарегистрироваться':'Войти','dialog[open]');
  await page.waitForSelector('dialog[open]',{hidden:true,timeout:maxWait});
}
async function get(page,path) {
  return page.evaluate(async path=>{
    const response=await fetch('/api/v1'+path,{credentials:'include'});
    return {status:response.status,data:await response.json()};
  },path);
}
async function noOverflow(page) {
  const widths=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  assert.ok(Math.max(...widths.slice(1))<=widths[0]+1,'Horizontal overflow: '+widths.join(' / '));
}
async function checkOption(page,label) {
  const handle=await page.waitForFunction((scope,label)=>{
    const item=[...(document.querySelector(scope)?.querySelectorAll('label')??[])].find(el=>el.textContent.trim()===label);
    return item?.querySelector('input[type=checkbox]');
  },{timeout:maxWait},workshop,label);
  await handle.asElement().click();await handle.dispose();
}
try {
  const owner=await openPage();
  await button(owner,'♛ Pro','.topbar');
  await text(owner,plan+' h2','Бесплатный доступ к Pro',{exact:true});
  assert.equal((await get(owner,'/me/entitlements')).status,401);
  assert.equal((await get(owner,'/learning/pro/tasks')).status,401);
  await button(owner,'Войти для бесплатной активации',plan);
  await text(owner,'dialog[open] h2','Вход в SkillTools',{exact:true});
  assert.equal(activationPosts.length,0,'Guest button must open sign-in without submitting activation');
  await button(owner,'Новый аккаунт','dialog[open]');
  await credentials(owner,email,'register');

  await button(owner,'♛ Pro','.topbar');
  const before=await get(owner,'/me/entitlements');
  assert.equal(before.status,200);
  assert.equal(before.data.plan,'free');
  assert.equal(before.data.billingEnabled,false);
  assert.equal((await get(owner,'/learning/pro/tasks')).status,403);
  await button(owner,'Активировать бесплатный доступ',plan);
  await text(owner,plan+' [role=status]','Бесплатный доступ активирован');
  const granted=await get(owner,'/me/entitlements');
  assert.equal(granted.data.plan,'pro-preview');
  assert.equal(granted.data.billingEnabled,false);
  assert.deepEqual(granted.data.entitlements,[{resource:'pro-preview',expiresAt:null}]);
  assert.equal(activationPosts.length,1);
  assert.equal(await owner.$(plan+' form'),null,'The plan page must not collect checkout data');
  assert.equal(await owner.$(plan+' input'),null,'The plan page must not collect payment details');
  console.log('PASS guest is directed to login; signed-in click grants free server entitlement without checkout');

  await button(owner,'Открыть мастерские Pro',plan);
  await text(owner,workshop+' h2','Профессиональные мастерские Pro',{exact:true});
  await button(owner,cohort+' · 0/4',workshop);
  await text(owner,workshop+' h3',stage,{exact:true});
  await checkOption(owner,'Поиск, 1-я волна');
  await checkOption(owner,'Соцсети, 1-я волна');
  await button(owner,'Проверить этап',workshop);
  await text(owner,workshop+' .feedback','Работа принята · 100/100');
  await text(owner,workshop+' button',cohort+' · 1/4',{exact:true});
  const tasks=await get(owner,'/learning/pro/tasks');
  assert.equal(tasks.status,200);
  assert.ok(tasks.data.completed.includes(taskId));
  assert.equal(tasks.data.workshops.length,3);
  assert.equal(tasks.data.workshops.every(w=>w.steps===4),true);
  assert.equal(tasks.data.tasks.length,4,'Only completed and next eligible stages are exposed');
  assert.equal(tasks.data.tasks.some(t=>t.id==='pro-stress-cac'),false);
  await owner.reload({waitUntil:'networkidle0'});
  await button(owner,'♛ Pro','.topbar');
  await text(owner,plan+' p','Бесплатный доступ активен.');
  assert.equal(activationPosts.length,1,'Reload must not reactivate');
  console.log('PASS real workshop stage graded and persisted; active status restored after reload');

  const phone=await openPage(360);
  await button(phone,'Войти','.topbar');
  await credentials(phone,email,'login');
  await button(phone,'Узнать больше','.pro-panel');
  await text(phone,plan+' p','Бесплатный доступ активен.');
  await noOverflow(phone);
  await button(phone,'Открыть мастерские Pro',plan);
  await text(phone,workshop+' button',cohort+' · 1/4',{exact:true});
  await button(phone,cohort+' · 1/4',workshop);
  await text(phone,workshop+' h3','Вклад когорты после CAC',{exact:true});
  await noOverflow(phone);

  const unrelated=await openPage(360);
  await button(unrelated,'Начать приключение','main');
  await credentials(unrelated,other,'register');
  await button(unrelated,'Узнать больше','.pro-panel');
  await text(unrelated,plan+' button','Активировать бесплатный доступ',{exact:true});
  const isolated=await get(unrelated,'/me/entitlements');
  assert.equal(isolated.data.plan,'free');
  assert.deepEqual(isolated.data.entitlements,[]);
  assert.equal((await get(unrelated,'/learning/pro/tasks')).status,403);
  await noOverflow(unrelated);
  assert.deepEqual(outbound,[],'No outbound payment provider or external web request');
  assert.deepEqual(providerRoutes,[],'No payment or checkout route requested');
  assert.deepEqual(uncaught,[]);
  console.log('PASS free entitlement + workshop progress persists across fresh 360 px login; different account stays free; no provider calls');
} finally {
  for(const context of contexts)await context.close();
  await browser.close();
}
