import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makePool} from '../apps/api/src/store.mjs';

const db=process.env.TEST_DATABASE_URL;
const base=process.env.SKILLTOOLS_BASE_URL??'http://localhost:5173';
const loopback=new Set(['127.0.0.1','localhost','[::1]']);
if(!db||!loopback.has(new URL(db).hostname)||!loopback.has(new URL(base).hostname)){
  throw new Error('Use a disposable local SkillTools API and PostgreSQL TEST_DATABASE_URL only.');
}
const driver=process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const pool=makePool(db);
const suffix=randomUUID(), playerMail='tuning-player-'+suffix+'@example.test';
const adminMail='tuning-admin-'+suffix+'@example.test';
const password='SkillTools QA #'+suffix;
const oldHero='Исходная кофейня QA',newHero='Новая кофейня QA';
const route='/admin/marketing-config';
const panel='main section[aria-labelledby="cafe-config-title"]';
const modal='dialog[open]';
const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const maxWait=12000, contexts=[], uncaught=[],configWrites=[];
async function openPage(){
  const context=await browser.createBrowserContext();contexts.push(context);
  const page=await context.newPage();page.on('pageerror',err=>uncaught.push(String(err)));
  page.on('request',req=>{
    if(req.method()==='PATCH'&&new URL(req.url()).pathname==='/api/v1'+route)
      configWrites.push({page,payload:JSON.parse(req.postData()??'{}')});
  });
  await page.setViewport({width:360,height:780,isMobile:true,hasTouch:true});
  await page.goto(base,{waitUntil:'networkidle0'});
  return page;
}
async function button(page,label,region='body',cardTitle=null){
  const match=await page.waitForFunction((label,region,cardTitle)=>{
    const normalize=s=>s.trim().replace(/\s+/gu,' ');
    const outer=document.querySelector(region);
    const scope=cardTitle?[...(outer?.querySelectorAll('article.job-card')??[])]
      .find(el=>normalize(el.querySelector('h2,h3')?.textContent??'')===cardTitle):outer;
    return [...(scope?.querySelectorAll('button')??[])].find(el=>
      el.getClientRects().length&&!el.disabled&&(normalize(el.textContent??'')===label||el.getAttribute('aria-label')===label));
  },{timeout:maxWait},label,region,cardTitle).catch(e=>{throw new Error('Button unavailable: '+label,{cause:e});});
  await match.asElement().evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));
  await match.asElement().click();await match.dispose();
}
async function text(page,query,part,{exact=false}={}) {
  await page.waitForFunction((q,t,exact)=>[...document.querySelectorAll(q)].some(el=>{
    const current=el.textContent?.trim().replace(/\s+/gu,' ')??'';
    return exact?current===t:current.includes(t);
  }),{timeout:maxWait},query,part,exact).catch(e=>{throw new Error('Missing: '+query+' → '+part,{cause:e});});
}
async function control(page,label) {
  const match=await page.waitForFunction((scope,label)=>{
    const normalize=s=>s.trim().replace(/\s+/gu,' ');
    return [...(document.querySelector(scope)?.querySelectorAll('label')??[])].find(el=>
      normalize([...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(''))===label
    )?.querySelector('input');
  },{timeout:maxWait},panel,label).catch(e=>{throw new Error('Field unavailable: '+label,{cause:e});});
  return match.asElement();
}
async function fill(page,label,value){
  const handle=await control(page,label);
  await handle.focus();
  await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
  await page.keyboard.sendCharacter(String(value));
  await handle.dispose();
}
async function noOverflow(page,where){
  const width=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  assert.ok(Math.max(...width.slice(1))<=width[0]+1,where+' horizontal overflow: '+width.join(' / '));
}
async function api(page,path,method='GET',body){
  return page.evaluate(async (path,method,body)=>{
    const res=await fetch('/api/v1'+path,{method,credentials:'include',...(body===undefined?{}:{
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    })});
    return {status:res.status,data:await res.json()};
  },path,method,body);
}
async function signup(page,address){
  await button(page,'Начать приключение','main');
  await page.type(modal+' input[name=email]',address);
  await page.type(modal+' input[name=password]',password);
  await button(page,'Зарегистрироваться',modal);
  await page.waitForSelector(modal,{hidden:true,timeout:maxWait});
}
async function createCafe(page,name){
  await button(page,'✦ Карта','.mobile-nav');
  await text(page,'main h1','Выбери профессию',{exact:true});
  await button(page,'Выбрать профессию','main','Интернет-маркетолог');
  await button(page,'Выбрать вакансию','main','Маркетолог небольшой кофейни');
  await page.focus('main form input[required]:not([type=radio])');
  await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
  await page.keyboard.sendCharacter(name);
  await button(page,'Начать работу','main');
  await text(page,'main h1','Кофейня «Зерно»',{exact:true});
  await text(page,'main .week-badge','Неделя 0',{exact:true});
  await button(page,'Закрыть окно',modal);
  const world=(await api(page,'/worlds')).data.find(x=>x.profile?.name===name);
  assert.ok(world);
  return world;
}
async function verifyOpening(page,check,budget){
  await text(page,'.status-panel .status-grid',budget+' ₽');
  await button(page,'Касса','main .scene-controls');
  await text(page,modal+' p','Стартовый чек '+check+' ₽');
  await noOverflow(page,'finance modal');
  await button(page,'Закрыть окно',modal);
}
try {
  const player=await openPage();
  await signup(player,playerMail);
  const old=await createCafe(player,oldHero);
  assert.equal(old.state.config.averageCheck,450);
  assert.equal(old.state.budget,50000);
  await verifyOpening(player,450,'50 000');

  await button(player,'Настройки','.mobile-nav');
  await text(player,'main h1','Настройки',{exact:true});
  assert.equal(await player.$(panel),null);
  assert.equal((await api(player,route)).status,403);
  const illegal=await api(player,route,'PATCH',{expectedVersion:0,config:{...old.state.config,averageCheck:1}});
  assert.equal(illegal.status,403);
  assert.equal(await player.$(panel),null);

  const admin=await openPage();
  await signup(admin,adminMail);
  const seeded=await pool.query("UPDATE skilltools_users SET role='administrator' WHERE email=$1",[adminMail]);
  assert.equal(seeded.rowCount,1,'Role fixture in isolated test DB');
  await button(admin,'Настройки','.mobile-nav');
  await text(admin,panel+' h2','Экономика кофейни «Зерно»',{exact:true});
  await text(admin,panel+' p','Действующая редакция: стандартная.');
  const original=await api(admin,route);
  assert.equal(original.status,200);
  assert.equal(original.data.version,0);
  assert.deepEqual(original.data.config,old.state.config);
  await fill(admin,'Средний чек, ₽',560);
  await fill(admin,'Стартовый рекламный бюджет, ₽',44000);
  assert.deepEqual((await api(admin,route)).data,original.data,'Admin drafting does not change current revision');
  assert.equal(configWrites.filter(call=>call.page===admin).length,0);
  await noOverflow(admin,'economy editor on phone');
  await button(admin,'Сохранить новую редакцию',panel);
  await text(admin,panel+' [role=status]','Настройки сохранены. Уже созданные миры не изменились.');
  await text(admin,panel+' p','Действующая редакция: 1.');
  const revised=await api(admin,route);
  assert.equal(revised.status,200);
  assert.equal(revised.data.version,1);
  assert.deepEqual(revised.data.config,{...original.data.config,averageCheck:560,initialBudget:44000});
  const changes=configWrites.filter(call=>call.page===admin);
  assert.equal(changes.length,1);
  assert.deepEqual(changes[0].payload,{expectedVersion:0,config:revised.data.config});
  await admin.reload({waitUntil:'networkidle0'});
  await button(admin,'Настройки','.mobile-nav');
  await text(admin,panel+' p','Действующая редакция: 1.');
  for(const [label,wanted] of [['Средний чек, ₽','560'],['Стартовый рекламный бюджет, ₽','44000']]){
    const handle=await control(admin,label);
    assert.equal(await handle.evaluate(el=>el.value),wanted);
    await handle.dispose();
  }

  assert.deepEqual((await api(player,'/worlds/'+old.id)).data,old);
  const next=await createCafe(player,newHero);
  assert.notEqual(next.id,old.id);
  assert.equal(next.state.marketingConfigVersion,1);
  assert.equal(next.state.config.averageCheck,560);
  assert.equal(next.state.budget,44000);
  await verifyOpening(player,560,'44 000');
  await button(player,'✦ Карта','.mobile-nav');
  await button(player,'Кофейня «Зерно» · '+oldHero+' · Неделя 0','main');
  await verifyOpening(player,450,'50 000');
  assert.deepEqual((await api(player,'/worlds/'+old.id)).data,old);
  assert.deepEqual((await api(player,'/worlds/'+next.id)).data,next);
  assert.equal((await api(player,route)).status,403);
  assert.deepEqual(uncaught,[]);
  console.log('PASS 360 px admin tuning: authorized versioned check/budget update, persisted settings, real new-world values, existing world unchanged and player forbidden');
} finally {
  for(const context of contexts)await context.close();
  await browser.close();
  // Immutable published tuning revision remains scoped to the disposable test database.
  await pool.query('DELETE FROM skilltools_users WHERE email=ANY($1)',[[playerMail,adminMail]]);
  await pool.end();
}
