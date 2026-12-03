import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {extname,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../apps/web/dist/demo/',import.meta.url));
const driver=process.env.PUPPETEER_ENTRY
  ?await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY))):await import('puppeteer-core');
const types={'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css',
  '.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(!path.startsWith('/Game/'))return res.writeHead(404).end();
  const file=resolve(root,path.slice(6)||'index.html');
  if(!file.startsWith(resolve(root)+sep))return res.writeHead(404).end();
  try{res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream'}).end(await readFile(file));}
  catch{res.end();}
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try{
  browser=await driver.default.launch({executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
    args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage(), requests=[], errors=[];
  page.on('request',req=>requests.push(req.url()));
  page.on('pageerror',err=>errors.push(String(err)));
  await page.setViewport({width:360,height:800});
  await page.goto('http://127.0.0.1:'+server.address().port+'/Game/',{waitUntil:'networkidle0'});
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{timeout:10000});
  assert.equal(await page.$eval('link[rel=manifest]',element=>new URL(element.href).pathname),'/Game/manifest.webmanifest');
  const ids=['neighbor-quality','office-breakfast','student-combo','regular-guest','test-local-offers','neighbor-quality'];
  async function turn(i){
    await page.click('#campaign input[value="'+ids[i]+'"]');
    await page.click('#campaign button[type=submit]');
    await page.waitForSelector('[data-offline-cafe-week="'+(i+1)+'"]');
  }
  await turn(0);
  await page.setOfflineMode(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('[data-offline-cafe-week="1"]');
  for(let i=1;i<ids.length;i++)await turn(i);
  await page.waitForSelector('#campaign [aria-label="Итог кампании"]');
  assert.match(await page.$eval('#campaign [aria-label="Итог кампании"]',el=>el.textContent),/устойчивый рост|вторую точку/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.ok(requests.length>0&&requests.every(url=>url.includes('/Game/')&&!url.includes('/api/')));
  assert.deepEqual(errors,[]);
  console.log('PASS production GitHub Pages layout at /Game/: six chapters, saved local progress, offline reload, no API requests, 360 px');
}finally{
  if(browser)await browser.close();
  server.close();
}
