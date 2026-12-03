import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {dirname,extname,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

// Build the production web app before running. Standalone fixtures avoid dependence on
// live accounts, payments, production deployment, or a particular database.
const DIST=resolve(dirname(fileURLToPath(import.meta.url)),'../apps/web/dist');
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
  const uncaught=[];
  page.on('pageerror',error=>uncaught.push(String(error)));
  const scope='#offline-practice';
  const notes='#offline-practice-notes';
  const lesson='#offline-practice-lesson';
  const feedback=scope+' .feedback';
  const status=scope+' [role=status]';
  const waitText=(selector, phrase)=>page.waitForFunction((q,t)=>document.querySelector(q)?.textContent?.includes(t),
    {timeout:10000},selector,phrase);
  const button=async phrase=>{
    const found=await page.waitForFunction((q,t)=>[...document.querySelectorAll(q+' button')].find(
      item=>item.textContent?.trim()===t&&!item.disabled),{timeout:10000},scope,phrase);
    await found.asElement().click();await found.dispose();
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
  await page.reload({waitUntil:'domcontentloaded'});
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
  assert.equal(calls.some(({method})=>method==='POST'||method==='PATCH'||method==='PUT'||method==='DELETE'),false);
  assert.deepEqual(uncaught,[]);
  console.log('PASS guest offline practice: cold offline reload after warm install, two calculations, persisted and deleted draft, offline private API unavailable, no server writes');
} finally {
  if(browser) await browser.close();
  server.close();
}
