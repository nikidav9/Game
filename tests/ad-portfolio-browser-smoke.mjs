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
const email='ad-portfolio-'+randomUUID()+'@example.test';
const password='SkillTools QA #'+randomUUID();
const maxWait=12000, contexts=[], uncaught=[], writeCalls=[];
const modal='dialog[open]';
const names=['Поиск завтрака QA','Кофе для соседей QA'];
const budgets=[3400,2600];
const submit='Провести неделю с кампаниями';

async function openPage(){
  const context=await browser.createBrowserContext();contexts.push(context);
  const page=await context.newPage();page.on('pageerror',err=>uncaught.push(String(err)));
  page.on('request',req=>{
    const route=new URL(req.url()).pathname;
    if(route.startsWith('/api/v1/worlds')&&!['GET','HEAD','OPTIONS'].includes(req.method()))writeCalls.push({
      method:req.method(),route,body:req.postData(),
    });
  });
  await page.setViewport({width:360,height:780,isMobile:true,hasTouch:true});
  await page.goto(base,{waitUntil:'networkidle0'});
  return page;
}
async function button(page,label,region='body',cardTitle=null){
  const wanted=Array.isArray(label)?label:[label];
  const match=await page.waitForFunction((wanted,region,cardTitle)=>{
    const normalize=s=>s.trim().replace(/\s+/gu,' ');
    const outer=document.querySelector(region);
    const scope=cardTitle?[...(outer?.querySelectorAll('article.job-card')??[])]
      .find(el=>normalize(el.querySelector('h2,h3')?.textContent??'')===cardTitle):outer;
    return [...(scope?.querySelectorAll('button')??[])].find(el=>
      el.getClientRects().length&&!el.disabled&&wanted.some(w=>normalize(el.textContent??'')===w||el.getAttribute('aria-label')===w));
  },{timeout:maxWait},wanted,region,cardTitle).catch(e=>{throw new Error('Button unavailable: '+wanted.join(' or '),{cause:e});});
  await match.asElement().evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));
  await match.asElement().click();await match.dispose();
}
async function text(page,query,part,{exact=false}={}) {
  await page.waitForFunction((q,t,exact)=>[...document.querySelectorAll(q)].some(el=>{
    const current=el.textContent?.trim().replace(/\s+/gu,' ')??'';
    return exact?current===t:current.includes(t);
  }),{timeout:maxWait},query,part,exact).catch(e=>{throw new Error('Missing: '+query+' → '+part,{cause:e});});
}
async function control(page,labels,kind) {
  const match=await page.waitForFunction((scope,labels,kind)=>{
    const outer=document.querySelector(scope), normalize=s=>s.trim().replace(/\s+/gu,' ');
    const candidates=[...(outer?.querySelectorAll(kind)??[])];
    return candidates.find(el=>labels.includes(el.getAttribute('aria-label')))
      ?? [...(outer?.querySelectorAll('label')??[])].find(el=>labels.some(l=>normalize([...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(''))===l)&&el.querySelector(kind))?.querySelector(kind);
  },{timeout:maxWait},modal,labels,kind).catch(e=>{throw new Error('Field unavailable: '+labels.join(' or '),{cause:e});});
  return match.asElement();
}
async function fill(page,labels,value){
  const handle=await control(page,labels,'input');
  await handle.focus();
  await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
  await page.keyboard.sendCharacter(String(value));
  await handle.dispose();
}
async function pick(page,labels,value){
  const handle=await control(page,labels,'select');
  assert.deepEqual(await handle.select(value),[value]);
  await handle.dispose();
}
const lineName=i=>['Название кампании '+i];
const lineBudget=i=>['Бюджет кампании '+i+', ₽','Бюджет кампании '+i,'Расход кампании '+i];
const lineChannel=i=>['Канал кампании '+i,'Канал продвижения '+i];
const lineAudience=i=>['Аудитория кампании '+i,'Аудитория '+i];
const lineOffer=i=>['Предложение кампании '+i,'Предложение '+i];
async function noOverflow(page,where){
  const width=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  assert.ok(Math.max(...width.slice(1))<=width[0]+1,where+' horizontal overflow: '+width.join(' / '));
}
async function get(page,path){
  return page.evaluate(async path=>{
    const res=await fetch('/api/v1'+path,{credentials:'include'});
    return {status:res.status,data:await res.json()};
  },path);
}
async function auth(page,kind){
  await button(page,kind==='register'?'Начать приключение':'Войти',kind==='register'?'main':'.topbar');
  await page.type(modal+' input[name=email]',email);
  await page.type(modal+' input[name=password]',password);
  await button(page,kind==='register'?'Зарегистрироваться':'Войти',modal);
  await page.waitForSelector(modal,{hidden:true,timeout:maxWait});
}
async function jumpPortfolio(page){
  await button(page,['Портфель кампаний','Несколько кампаний','Кампании'],modal);
  await text(page,modal,'Активный бюджет');
}
async function submitEnabled(page){
  return page.$eval(modal,(dialog,label)=>[...dialog.querySelectorAll('button')]
    .find(el=>el.textContent?.trim()===label)?.disabled===false,submit);
}
async function value(page,labels,kind='input'){
  const handle=await control(page,labels,kind);
  const current=await handle.evaluate(el=>el.value);await handle.dispose();
  return current;
}
try {
  const player=await openPage();
  await auth(player,'register');
  await text(player,'main h1','Выбери профессию',{exact:true});
  await button(player,'Выбрать профессию','main','Интернет-маркетолог');
  await button(player,'Выбрать вакансию','main','Маркетолог небольшой кофейни');
  await player.type('main form input[required]:not([type=radio])','Первая реклама QA');
  await button(player,'Начать работу','main');
  await text(player,'main h1','Кофейня «Зерно»',{exact:true});
  await text(player,'main .week-badge','Неделя 0',{exact:true});
  await button(player,'Закрыть окно',modal);
  const [before]=(await get(player,'/worlds')).data;
  assert.equal(before.version,0);
  assert.equal(before.state.week,0);
  const writesBefore=writeCalls.length;
  await button(player,'Открыть рекламный кабинет','main');
  await jumpPortfolio(player);

  const lineCount=()=>player.$$eval(modal+' .ad-portfolio-form fieldset',els=>els.length);
  for(let tries=0;tries<2&&await lineCount()<2;tries++)await button(player,'Добавить кампанию',modal);
  assert.equal(await lineCount(),2);
  await fill(player,lineName(1),names[0]);
  await fill(player,lineName(2),names[1]);
  await pick(player,lineChannel(1),'search');
  await pick(player,lineChannel(2),'local');
  await pick(player,lineAudience(1),'office');
  await pick(player,lineAudience(2),'neighbors');
  await pick(player,lineOffer(1),'combo');
  await pick(player,lineOffer(2),'quality');

  await fill(player,lineBudget(1),30000);
  await fill(player,lineBudget(2),30000);
  assert.equal(await submitEnabled(player),false,'Combined active total 60000 exceeds 50000');
  await text(player,modal,'Активный бюджет: 60 000');
  await button(player,'Приостановить кампанию 2',modal);
  await text(player,modal,'Активный бюджет: 30 000');
  assert.equal(await submitEnabled(player),true,'Paused campaign excluded from active budget');
  await button(player,'Возобновить кампанию 2',modal);
  await text(player,modal,'Активный бюджет: 60 000');
  assert.equal(await submitEnabled(player),false);
  await fill(player,lineBudget(1),budgets[0]);
  await fill(player,lineBudget(2),budgets[1]);
  await text(player,modal,'Активный бюджет: 6 000');
  assert.equal(await submitEnabled(player),true);
  assert.equal(writeCalls.length,writesBefore,'Editing, pausing and resuming did not write to the server');
  assert.deepEqual((await get(player,'/worlds/'+before.id)).data,before);
  await noOverflow(player,'portfolio draft on phone');

  await button(player,submit,modal);
  await text(player,'main .week-badge','Неделя 1',{exact:true});
  await text(player,'main h2','Итоги недели 1',{exact:true});
  assert.equal(writeCalls.length,writesBefore+1,'Exactly one gameplay write for combined campaign');
  const sent=writeCalls.at(-1);
  assert.equal(sent.route,'/api/v1/worlds/'+before.id+'/advance');
  const payload=JSON.parse(sent.body);
  assert.equal(payload.expectedVersion,0);
  assert.equal(payload.decision.campaigns.length,2);
  const [confirmed]=(await get(player,'/worlds')).data;
  assert.equal(confirmed.id,before.id);
  assert.equal(confirmed.version,1);
  assert.equal(confirmed.state.week,1);
  assert.equal(confirmed.state.history.length,1);
  assert.equal(confirmed.state.history[0].metrics.spend,6000);
  assert.notDeepEqual(confirmed.state.history,before.state.history);
  const storedLines=confirmed.state.history[0].decision.campaigns;
  const reported=confirmed.state.history[0].metrics.campaigns;
  assert.deepEqual(storedLines.map(row=>[row.name,row.channel,row.budget,row.active]),
    [[names[0],'search',budgets[0],true],[names[1],'local',budgets[1],true]]);
  assert.deepEqual(reported.map(row=>[row.name,row.spend]),names.map((name,i)=>[name,budgets[i]]));
  assert.ok(reported.every(row=>Number.isSafeInteger(row.conversions)&&row.conversions>0));
  assert.equal(confirmed.state.history[0].metrics.conversions,reported.reduce((sum,row)=>sum+row.conversions,0));

  await button(player,'Открыть рекламный кабинет','main');
  await jumpPortfolio(player);
  await text(player,modal,'Сравнение кампаний');
  const table=modal+' [aria-label="Таблица сравнения кампаний"] table';
  await player.waitForSelector(table,{visible:true,timeout:maxWait});
  assert.deepEqual(await player.$$eval(table+' tbody tr',rows=>rows.map(tr=>{
    const read=n=>Number(tr.querySelectorAll('td')[n].textContent.replace(/[^0-9]/gu,''));
    return [tr.querySelector('th').firstChild.textContent,read(0),read(3)];
  })),reported.map(row=>[row.name,row.spend,row.conversions]),'Per-line costs/conversions shown exactly as in the confirmed report');
  assert.deepEqual(await Promise.all([value(player,lineName(1)),value(player,lineName(2))]),names);
  assert.deepEqual(await Promise.all([value(player,lineBudget(1)),value(player,lineBudget(2))]),budgets.map(String));
  await noOverflow(player,'portfolio report on phone');
  await button(player,'Одна кампания',modal);
  await jumpPortfolio(player);
  assert.deepEqual(await Promise.all([value(player,lineName(1)),value(player,lineName(2))]),names);
  await button(player,'Закрыть окно',modal);

  await button(player,'✦ Карта','.mobile-nav');
  await button(player,'Кофейня «Зерно» · Первая реклама QA · Неделя 1','main');
  await button(player,'Открыть рекламный кабинет','main');
  await jumpPortfolio(player);
  assert.deepEqual(await Promise.all([value(player,lineName(1)),value(player,lineName(2))]),names);
  await button(player,'Закрыть окно',modal);
  await player.reload({waitUntil:'networkidle0'});
  await text(player,'main .week-badge','Неделя 1',{exact:true});
  assert.deepEqual((await get(player,'/worlds')).data,[confirmed]);
  await button(player,'Открыть рекламный кабинет','main');
  await jumpPortfolio(player);
  assert.deepEqual(await Promise.all([value(player,lineName(1)),value(player,lineName(2))]),names);
  await text(player,modal,'Сравнение кампаний');
  await noOverflow(player,'reopened portfolio on phone');
  assert.equal(writeCalls.length,writesBefore+1);
  assert.deepEqual(uncaught,[]);
  console.log('PASS 360 px portfolio: isolated two-line drafting and pause/resume, total-budget guard, one confirmed week, actual spend and persisted plan/report across navigation and reload');
} finally {
  for(const context of contexts)await context.close();
  await browser.close();
}
