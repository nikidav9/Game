import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {dirname,extname,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

// Build the production web app before running. Standalone fixtures avoid dependence on
// live accounts, payments, production deployment, or a particular database.
const DIST=resolve(process.env.SKILLTOOLS_WEB_DIST??resolve(dirname(fileURLToPath(import.meta.url)),'../apps/web/dist'));
const driver=process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const types={'.html':'text/html;charset=utf-8','.js':'application/javascript;charset=utf-8','.css':'text/css;charset=utf-8',
  '.json':'application/json;charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
const fakePrivate='test-private-'+randomUUID();
const uniqueDraft='Только этот браузер: '+randomUUID();
const calls=[];
let networkDown=false;
const server=createServer(async(req,res)=>{
  if(networkDown){req.socket.destroy();return;}
  const path=new URL(req.url??'/','http://localhost').pathname;
  if(path.startsWith('/api/')){
    calls.push({path,method:req.method});
    const result=path==='/api/v1/test-private'?[200,{value:fakePrivate}]:
      path==='/api/v1/auth/capabilities'?[200,{emailActions:false}]:[401,{message:'Гость'}];
    res.writeHead(result[0],{'Content-Type':types['.json'],'Cache-Control':'private, no-store'});
    res.end(JSON.stringify(result[1]));return;
  }
  const file=resolve(DIST,'.'+(path==='/'?'/index.html':path));
  if(!file.startsWith(DIST+sep)){res.writeHead(404).end();return}
  try{
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});
    res.end(body);
  }catch{res.writeHead(404).end()}
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await driver.default.launch({
    executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
    args:['--no-sandbox','--disable-dev-shm-usage'],
  });
  const primary=await browser.createBrowserContext();
  const page=await primary.newPage();
  await page.setViewport({width:360,height:780,isMobile:true,hasTouch:true});
  const uncaught=[],browserWrites=[];
  page.on('request',req=>{
    if(new URL(req.url()).pathname.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(req.method()))browserWrites.push(req.url());
  });
  page.on('pageerror',error=>uncaught.push(String(error)));
  const scope='#offline-practice';
  const notes='#offline-practice-notes';
  const lesson='#offline-practice-lesson';
  const feedback=scope+' .feedback';
  const status=scope+' [role=status]';
  const waitText=(selector, phrase)=>page.waitForFunction((q,t)=>document.querySelector(q)?.textContent?.includes(t),
    {timeout:10000},selector,phrase);
  const button=async (phrase,region=scope)=>{
    const found=await page.waitForFunction((q,t)=>[...document.querySelectorAll(q+' button')].find(
      item=>item.textContent?.trim()===t&&!item.disabled),{timeout:10000},region,phrase);
    await found.asElement().evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));
    await found.asElement().click();await found.dispose();
  };
  const noOverflow=async phase=>{
    const widths=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
    assert.ok(Math.max(...widths.slice(1))<=widths[0]+1,phase+' horizontal overflow: '+widths.join(' / '));
  };
  await page.goto(base,{waitUntil:'networkidle0'});
  await waitText(scope,'Офлайн-тренировка');
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{timeout:10000});
  assert.equal(await page.evaluate(async()=> {
    const response=await fetch('/api/v1/test-private',{credentials:'include'});
    return (await response.json()).value;
  }),fakePrivate);
  const entries=await page.evaluate(async()=>{
    const names=await caches.keys();
    return (await Promise.all(names.map(async name=>(await (await caches.open(name)).keys()).map(q=>new URL(q.url).pathname)))).flat();
  });
  assert.equal(entries.some(path=>path.startsWith('/api/')),false);
  assert.ok(entries.includes('/index.html')&&entries.some(path=>/\/assets\/.*\.js$/.test(path)));
  await page.setOfflineMode(true);
  networkDown=true;
  const cold=await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(cold?.fromServiceWorker(),true,'Cold offline navigation must be served by service worker');
  await waitText(scope,'Сейчас офлайн');
  assert.equal(await page.evaluate(async()=>{
    try{await fetch('/api/v1/test-private',{credentials:'include'});return false}catch{return true}
  }),true,'API responses must not be replayed offline');
  await button('Рассчитать вариант');
  await waitText(feedback,'33 гостя');
  await page.click(scope+' input[value=wide]');
  await button('Рассчитать вариант');
  await waitText(feedback,'11 гостей');
  await page.select(lesson,'school');
  await page.click(scope+' input[value=contest]');
  await button('Рассчитать вариант');
  await waitText(feedback,'3 оплаты');
  await page.type(notes,uniqueDraft);
  await button('Сохранить черновик');
  await waitText(status,'Черновик сохранён');
  networkDown=false;
  const independent=await browser.createBrowserContext();
  try{
    const unrelatedPage=await independent.newPage();
    await unrelatedPage.goto(base,{waitUntil:'networkidle0'});
    await unrelatedPage.waitForFunction(q=>document.querySelector(q)?.value===''&&!document.querySelector(q)?.disabled,
      {timeout:10000},notes);
    assert.equal(await unrelatedPage.$eval(lesson,el=>el.value),'cafe');
  }finally{await independent.close();networkDown=true}
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction((selector,expected)=>document.querySelector(selector)?.value===expected,
    {timeout:10000},notes,uniqueDraft);
  assert.equal(await page.$eval(lesson,el=>el.value),'school');
  assert.equal(await page.$eval(scope+' input:checked',el=>el.value),'contest');
  await button('Рассчитать вариант');
  await waitText(feedback,'3 оплаты');
  await button('Удалить черновик');
  await waitText(status,'Черновик удалён');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(q=>document.querySelector(q)?.value===''&&!document.querySelector(q)?.disabled,
    {timeout:10000},notes);
  const campaign='section[aria-label="Локальная кампания кофейни «Зерно»"]';
  const campaignStorage='skilltools-offline-cafe-campaign-v1';
  await page.waitForSelector(campaign,{visible:true,timeout:10000});
  const path=['neighbor-quality','office-breakfast','student-combo','regular-guest','test-local-offers','neighbor-quality'];
  const hasEnding=async()=>await page.waitForFunction(
    region=>[...document.querySelectorAll(region+' h3, '+region+' h4')].some(el=>/^Кофейня (вышла на устойчивый рост|готова открыть вторую точку)/u.test(el.textContent??'')),
    {timeout:10000},campaign);
  const waitWeek=week=>page.waitForFunction((region,week)=>document.querySelector(region+' [data-offline-cafe-week]')?.textContent?.trim()==='Неделя '+week,{timeout:10000},campaign,week);
  const simulateWeek=async index=>{
    await waitText(campaign+' section[aria-label="Текущая глава"] .eyebrow','Глава '+index+' из 6');
    const option=campaign+' input[type=radio][value="'+path[index-1]+'"]';
    await page.waitForSelector(option,{visible:true,timeout:10000});
    await page.$eval(option,el=>el.scrollIntoView({block:'center',inline:'nearest'}));
    await page.click(option);
    await button('Провести неделю',campaign);
    await waitWeek(index);
    await noOverflow('guest café week '+index);
  };
  await waitWeek(0);
  await simulateWeek(1);
  await simulateWeek(2);
  const savedChoices=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)??'[]'),campaignStorage);
  assert.deepEqual(await savedChoices(),path.slice(0,2),'Only canonical guest decision IDs are persisted');
  assert.equal((await page.reload({waitUntil:'domcontentloaded'}))?.fromServiceWorker(),true);
  await waitWeek(2);
  for(let week=3;week<=6;week++)await simulateWeek(week);
  await hasEnding();
  assert.equal(await page.$(campaign+' button[type=submit]'),null,'Completed campaign offers no additional turn');
  assert.equal((await page.reload({waitUntil:'domcontentloaded'}))?.fromServiceWorker(),true);
  await waitWeek(6);
  await hasEnding();
  assert.deepEqual(await savedChoices(),path);
  await button('Начать заново',campaign);
  await waitWeek(6);
  await button('Подтвердить сброс',campaign);
  await waitWeek(0);
  assert.equal((await page.reload({waitUntil:'domcontentloaded'}))?.fromServiceWorker(),true);
  await waitWeek(0);
  assert.deepEqual(await savedChoices(),[],'Reset removes the persisted choices');
  await noOverflow('guest café reset');
  console.log('PASS guest six-week café in cold offline Chromium at 360 px: advances, resumes after reload, keeps final and resets');
  assert.equal(calls.some(({method})=>method==='POST'||method==='PATCH'||method==='PUT'||method==='DELETE'),false);
  assert.deepEqual(browserWrites,[],'The guest campaign never even attempts an API write');
  assert.deepEqual(uncaught,[]);
  console.log('PASS guest offline practice: cold offline reload after warm install, two calculations, persisted and deleted draft, offline private API unavailable, no server writes');
} finally {
  if(browser) await browser.close();
  server.close();
}
