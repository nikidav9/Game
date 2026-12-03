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
const base=process.env.SKILLTOOLS_BASE_URL??'http://localhost:5173';
const pool=makePool(db);
const suffix=randomUUID();
const oldId=randomUUID(), newId=randomUUID();
const title='Сценарий проверки '+suffix.slice(0,8);
const newTitle=title+' (актуальный)';
const slug='qa-browser-'+suffix;
const oldEnding='Проверенная концовка прежней редакции.';
const newEnding='Другая концовка новой редакции.';
const hero='Личное имя QA';
const email='experience-'+suffix+'@example.test';
const password='SkillTools QA #'+suffix;
const observer='experience-observer-'+suffix+'@example.test';
const graph=ending=>({
  entry:'opening',skills:[{id:'brief',title:'Понимание брифа'}],
  nodes:[
    {id:'opening',title:'Начало тестовой истории',body:'Оцени ситуацию.',skills:['brief'],next:['review','short']},
    {id:'review',title:'Подробный разбор',body:'Продолжи выбранный маршрут.',next:['end']},
    {id:'short',title:'Сокращённый путь',body:'Эта ветка не была выбрана.',next:['end']},
    {id:'end',title:'Финал тестовой истории',body:ending,terminal:true},
  ],
});
async function createFixture(id,revision,label,ending) {
  await pool.query(`
    INSERT INTO skilltools_content_revisions(id,slug,revision,title,graph,status,published_at)
    VALUES($1,$2,$3,$4,$5,'published',now())`,[id,slug,revision,label,graph(ending)]);
}

const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const maxWait=12000, contexts=[], uncaught=[];
async function openPage(width=1440) {
  const context=await browser.createBrowserContext();contexts.push(context);
  const page=await context.newPage();page.on('pageerror',err=>uncaught.push(String(err)));
  await page.setViewport({width,height:width===360?780:1000,isMobile:width===360,hasTouch:width===360});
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
async function login(page,address,kind='login'){
  await button(page,kind==='register'?'Начать приключение':'Войти',kind==='register'?'main':'.topbar');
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
async function assertNoOverflow(page) {
  const widths=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  assert.ok(Math.max(...widths.slice(1))<=widths[0]+1,'Horizontal overflow: '+widths.join(' / '));
}
try {
  await createFixture(oldId,1,title,oldEnding);
  const player=await openPage();
  await player.goto(base,{waitUntil:'networkidle0'});
  await login(player,email,'register');
  await button(player,'▣ Сценарии','.topbar');
  await text(player,'main h1','Авторские сценарии',{exact:true});
  await button(player,'Выбрать сценарий','main',title);
  await player.type('main form input[required]',hero);
  await button(player,'Начать сценарий','main');
  await text(player,'main h1',title,{exact:true});
  await text(player,'main .week-badge','Ход 0',{exact:true});
  await player.click('input[name=authored-option][value=review]');
  await button(player,'Принять решение','main');
  await text(player,'main .week-badge','Ход 1',{exact:true});
  await text(player,'main h2','Подробный разбор',{exact:true});
  const [record]=(await get(player,'/worlds')).data;
  assert.equal(record.state.currentNode,'review');
  assert.equal(record.state.revisionId,oldId);

  await pool.query("UPDATE skilltools_content_revisions SET status='archived' WHERE id=$1",[oldId]);
  await createFixture(newId,2,newTitle,newEnding);
  await player.reload({waitUntil:'networkidle0'});
  await text(player,'main h1',title,{exact:true});
  await text(player,'main .week-badge','Ход 1',{exact:true});
  await button(player,'▣ Сценарии','.topbar');
  await text(player,'main article.job-card h2',newTitle,{exact:true});
  assert.equal((await player.$$eval('main article.job-card h2',els=>els.map(el=>el.textContent?.trim()))).includes(title),false);
  await button(player,title+' · Редакция 1 · Ход 1','main');
  await player.click('input[name=authored-option][value=end]');
  await button(player,'Принять решение','main');
  await text(player,'main p',oldEnding,{exact:true});
  assert.equal((await get(player,'/worlds/'+record.id)).data.state.status,'complete');
  console.log('PASS authored catalog launch, selected branch, saved revision still playable after archive and replacement');

  await button(player,'▥ Навыки','.sidebar');
  await text(player,'main h2','Практический тренажёр',{exact:true});
  await player.waitForSelector('select[aria-label="Задача практики"] option[value=segment-need]',{timeout:maxWait});
  assert.deepEqual(await player.select('select[aria-label="Задача практики"]','segment-need'),['segment-need']);
  await player.click('input[name=practice-segment-need][value=morning]');
  await button(player,'Проверить ответ','main section[aria-label="Практический тренажёр"]');
  await text(player,'main .feedback','Задача зачтена');
  await text(player,'main .feedback','Освоение навыка: ');
  const verified=await get(player,'/learning/progress');
  assert.equal(verified.status,200);
  assert.equal(verified.data.skills.length,1);
  assert.equal(verified.data.skills[0].attempts,1);
  const viewer=await openPage(360);
  await viewer.goto(base,{waitUntil:'networkidle0'});
  assert.equal((await get(viewer,'/learning/progress')).status,401);
  console.log('PASS real practice grade and mastery, anonymous access denied');

  await button(player,'◇ Мои проекты','.sidebar');
  await text(player,'main h2','Ссылка на учебное портфолио',{exact:true});
  const publicSection=await player.waitForFunction(()=>[...document.querySelectorAll('main section')].find(el=>el.querySelector('h2')?.textContent==='Ссылка на учебное портфолио'));
  const checkPublic=await publicSection.asElement().$$('input[type=checkbox]');
  assert.equal(checkPublic.length,2);
  assert.equal(await publicSection.asElement().$eval('button[type=submit]',el=>el.disabled),true);
  await checkPublic[0].click();
  assert.equal(await publicSection.asElement().$eval('button[type=submit]',el=>el.disabled),true,'Publishing requires explicit acknowledgement');
  await checkPublic[1].click();
  await button(player,'Создать ссылку','main');
  const publicLink=await player.waitForSelector('main a[href*="#portfolio="]',{visible:true,timeout:maxWait});
  const href=await publicLink.evaluate(el=>el.href);
  await viewer.goto(href,{waitUntil:'networkidle0'});
  await text(viewer,'main h1','Учебное портфолио SkillTools',{exact:true});
  await text(viewer,'main li','Авторский сценарий: 2 ходов');
  const rendered=await viewer.$eval('main',el=>el.textContent);
  assert.ok(!rendered.includes(hero)&&!rendered.includes(email));
  const port=await get(viewer,'/portfolio/public/'+new URL(href).hash.split('=')[1]);
  assert.equal(port.status,200);
  assert.deepEqual(port.data.projects,[{campaign:'Авторский сценарий',completed:true,confirmedTurns:2,checkedLabs:0}]);
  assert.ok(!JSON.stringify(port.data).includes(hero)&&!JSON.stringify(port.data).includes(email));
  await assertNoOverflow(viewer);
  await button(player,'Отозвать ссылку','main');
  await button(player,'Подтвердить отзыв ссылки','main');
  await player.waitForSelector('main a[href*="#portfolio="]',{hidden:true,timeout:maxWait});
  await viewer.reload({waitUntil:'networkidle0'});
  await text(viewer,'main [role=alert]','Ссылка не найдена или была отозвана.');
  console.log('PASS opt-in public portfolio shows only summary at 360 px and revocation actually removes it');

  await button(player,'Настройки','.topbar');
  await text(player,'main h1','Настройки',{exact:true});
  const animation='main .settings-options select';
  const sound='main .settings-options input[type=checkbox]';
  assert.deepEqual(await player.select(animation,'off'),['off']);
  await player.waitForFunction(query=>!document.querySelector(query)?.disabled,{},animation);
  await player.click(sound);
  await player.waitForFunction(query=>!document.querySelector(query)?.disabled,{},sound);
  assert.deepEqual((await get(player,'/me/settings')).data,{motion:false,sound:true});
  const fresh=await openPage(360);
  await fresh.goto(base,{waitUntil:'networkidle0'});
  await login(fresh,email);
  await button(fresh,'Настройки','.mobile-nav');
  await text(fresh,'main h1','Настройки',{exact:true});
  await fresh.waitForFunction((a,s)=>document.querySelector(a)?.value==='off'&&document.querySelector(s)?.checked,{},animation,sound);
  await assertNoOverflow(fresh);
  assert.deepEqual((await get(fresh,'/learning/progress')).data.skills,verified.data.skills);
  // A different signed-in player sees no attempts, not the first player's mastery.
  await viewer.goto(base,{waitUntil:'networkidle0'});
  await login(viewer,observer,'register');
  assert.equal((await get(viewer,'/learning/progress')).data.skills.length,0);
  assert.deepEqual((await get(viewer,'/me/settings')).data,{motion:null,sound:false});
  assert.deepEqual(uncaught,[]);
  console.log('PASS settings restored and progress scoped across fresh mobile sessions');
} finally {
  for(const context of contexts)await context.close();
  await browser.close();
  await pool.query('DELETE FROM skilltools_users WHERE email=ANY($1)',[[email,observer]]);
  await pool.query('DELETE FROM skilltools_content_revisions WHERE id=ANY($1)',[[oldId,newId]]);
  await pool.end();
}
