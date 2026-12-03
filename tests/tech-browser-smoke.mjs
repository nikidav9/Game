import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';

const driver=process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const base=process.env.SKILLTOOLS_BASE_URL??'http://localhost:5173';
const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const email='tech-smoke-'+randomUUID()+'@example.test';
const password='SkillTools QA #'+randomUUID();
const errors=[];
const contextList=[];
const downloadDir=await mkdtemp(join(tmpdir(),'skilltools-portfolio-test-'));
const maxWait=12000;
const matrix=[
  {id:'python',profession:'Python-разработчик',world:'Первый стартап',hero:'Мира Тест',period:'Спринт',lab:'Сумма заказа',option:'guard',
    bad:'def total(price_kopecks, quantity):\n    return price_kopecks + quantity',good:'def total(price_kopecks, quantity):\n    return price_kopecks * quantity'},
  {id:'javascript',profession:'JavaScript-разработчик',world:'Веб-студия «Пиксель»',hero:'Пиксель Тест',period:'Релиз',lab:'Витрина клиента',option:'responsive',
    bad:'<article id="qa-untrusted-marker"><h2>Чайник QA</h2><button>Заказать QA</button></article>',
    good:'<article id="qa-untrusted-marker"><h2>Чайник QA</h2><p class="price">1 900 ₽</p><button>Заказать QA</button></article>'},
  {id:'sql',profession:'Аналитик данных (SQL)',world:'Компания «Оборот»',hero:'Лена Тест',period:'Неделя',lab:'Отклонения продаж',option:'paid',
    bad:'SELECT id, product_id, quantity FROM orders ORDER BY id;',
    good:"SELECT id, product_id, quantity FROM orders WHERE status = 'paid' ORDER BY id;"},
];

async function text(page,query,part,{exact=false}={}) {
  await page.waitForFunction((q,t,exact)=>[...document.querySelectorAll(q)].some(el=>{
    const current=el.textContent?.trim().replace(/\s+/gu,' ')??'';
    return exact?current===t:current.includes(t);
  }),{timeout:maxWait},query,part,exact).catch(e=>{throw new Error('Text missing: '+query+' → '+part,{cause:e});});
}
async function button(page,label,region='body',cardTitle=null) {
  const match=await page.waitForFunction((label,region,cardTitle)=>{
    const normalize=s=>s.trim().replace(/\s+/gu,' ');
    const scope=document.querySelector(region);
    const card=cardTitle?[...(scope?.querySelectorAll('article.job-card')??[])]
      .find(el=>normalize(el.querySelector('h2,h3')?.textContent??'')===cardTitle):scope;
    return [...(card?.querySelectorAll('button')??[])].find(el=>
      el.getClientRects().length&&!el.disabled&&(normalize(el.textContent??'')===label||el.getAttribute('aria-label')===label));
  },{timeout:maxWait},label,region,cardTitle).catch(e=>{throw new Error('Button unavailable: '+label+(cardTitle?' ('+cardTitle+')':''),{cause:e});});
  await match.asElement().click();await match.dispose();
}
async function openPage(width,height) {
  const context=await browser.createBrowserContext({downloadBehavior:{policy:'allow',downloadPath:downloadDir}});contextList.push(context);
  const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
  await page.setViewport({width,height,isMobile:width===360,hasTouch:width===360});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.goto(base,{waitUntil:'networkidle0'});
  return page;
}
async function auth(page,mode) {
  if(mode==='register') await button(page,'Начать приключение','main');
  else await button(page,'Войти','.topbar');
  await page.type('dialog[open] input[name=email]',email);
  await page.type('dialog[open] input[name=password]',password);
  await button(page,mode==='register'?'Зарегистрироваться':'Войти','dialog[open]');
  await page.waitForSelector('dialog[open]',{hidden:true,timeout:maxWait});
}
async function editSource(page,source) {
  const editor='main .cm-content[contenteditable=true]';
  await page.waitForSelector(editor,{visible:true,timeout:maxWait});
  await page.click(editor);
  await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
  await page.keyboard.sendCharacter(source);
  // Compare rendered lines, not HTML or injected browser state.
  assert.equal((await page.$$eval(editor+' .cm-line', els=>els.map(el=>el.textContent).join('\n'))).trimEnd(),source);
}
async function period(page,track,index) {
  await text(page,'main .world-hero .week-badge',track.period+' '+index,{exact:true});
}
async function findWorlds(page) {
  return page.evaluate(async () => {
    const response=await fetch('/api/v1/worlds',{credentials:'include'});
    if(!response.ok) throw new Error('List worlds: '+response.status);
    const value=await response.json();
    return Array.isArray(value)?value:value.worlds;
  });
}
async function assertNoOverflow(page) {
  const dimensions=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  if(Math.max(...dimensions.slice(1))>dimensions[0]+1) {
    const beyond=await page.$$eval('body *',els=>els.flatMap(el=>{
      const r=el.getBoundingClientRect();return r.right>document.documentElement.clientWidth+1&&r.width>0?
        [[el.tagName,el.getAttribute('class'),r.width.toFixed(1),r.right.toFixed(1)]]:[];
    }).slice(0,30));
    assert.fail('Horizontal overflow: '+dimensions.join(' / ')+'; '+JSON.stringify(beyond));
  }
}
async function openTrack(page,track) {
  await button(page,'✦ Профессии','.topbar');
  await text(page,'main h1','Выбери профессию',{exact:true});
  await button(page,'Выбрать профессию','main',track.profession);
  await text(page,'main h1','Учебные вакансии',{exact:true});
  await button(page,'Выбрать вакансию','main');
  await text(page,'main h1','Создай своего героя',{exact:true});
  const input='main form input[required]:not([type=radio])';
  await page.$eval(input,el=>el.focus());
  await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
  await page.keyboard.sendCharacter(track.hero);
  await button(page,'Начать работу','main');
  await text(page,'main h1',track.world,{exact:true});
  await text(page,'main h2',track.lab,{exact:true});
  await period(page,track,0);
}
try {
  const desktop=await openPage(1440,1000);
  await button(desktop,'Играть без регистрации','main');
  await button(desktop,'Рассчитать неделю','main');
  await text(desktop,'main .feedback','Было 12, стало ');
  const demoBefore=await desktop.$eval('main .feedback',el=>el.textContent);
  await desktop.click('main input[name=demo-strategy][value=wide]');
  await button(desktop,'Рассчитать неделю','main');
  await desktop.waitForFunction(old=>document.querySelector('main .feedback')?.textContent!==old,{},demoBefore);
  assert.equal((await desktop.evaluate(()=>fetch('/api/v1/me').then(r=>r.status))),401,'Demo must not create a signed-in session');
  console.log('PASS guest café demo compares alternative strategies without signing in');
  await auth(desktop,'register');
  const IDs=[];
  for(const track of matrix) {
    await openTrack(desktop,track);
    const initial=(await findWorlds(desktop)).find(w=>w.state.trackId===track.id);
    assert.ok(initial,'World was saved for '+track.id);
    IDs.push(initial.id);
    assert.ok(await desktop.$('main .scene-wrap svg'),'Interactive SVG scene is visible');
    await editSource(desktop,track.bad);
    if(track.id==='python') {
      // Let the browser finish the IndexedDB write before simulating a reload.
      const draftKey=initial.id+':totals';
      await desktop.waitForFunction(key=>new Promise(resolve=>{
        const req=indexedDB.open('skilltools-drafts',1);
        req.onsuccess=()=>{
          const db=req.result;
          if(!db.objectStoreNames.contains('campaign')){db.close();resolve(false);return;}
          const result=db.transaction('campaign').objectStore('campaign').get(key);
          result.onsuccess=()=>{db.close();resolve(typeof result.result?.source==='string');};
          result.onerror=()=>{db.close();resolve(false);};
        };
        req.onerror=()=>resolve(false);
      }),{timeout:maxWait},draftKey);
      await desktop.reload({waitUntil:'networkidle0'});
      await period(desktop,track,0);
      await desktop.waitForFunction(source=>[...document.querySelectorAll('main .cm-content .cm-line')].map(e=>e.textContent).join('\n').trimEnd()===source,{timeout:maxWait},track.bad);
      console.log('PASS unsubmitted editor draft restored after reload');
    }
    await desktop.click('main input[name=tech-option][value='+track.option+']');
    await button(desktop,'Проверить и применить','main');
    await text(desktop,'main [role=alert]','Ход не применён');
    await period(desktop,track,0);
    const rejected=(await findWorlds(desktop)).find(w=>w.id===initial.id);
    assert.equal(rejected.version,initial.version,track.id+' failed grade must not mutate progress');
    assert.equal(await desktop.$('#qa-untrusted-marker'),null,'User HTML is not injected in the DOM');
    await editSource(desktop,track.good);
    await button(desktop,'Проверить и применить','main');
    await period(desktop,track,1);
    await text(desktop,'main h2','Итоги: '+track.period.toLowerCase()+' 1',{exact:true});
    const applied=(await findWorlds(desktop)).find(w=>w.id===initial.id);
    assert.notDeepEqual(applied.state.metrics,initial.state.metrics,track.id+' decision changes business state');
    assert.equal(applied.state.history[0].grade.passed,true);
    if(track.id==='javascript') {
      await text(desktop,'main [aria-label="Учебный макет карточки товара"]','Чайник QA');
      assert.equal(await desktop.$('#qa-untrusted-marker'),null,'Validated HTML is not injected; only structured preview is rendered');
    }
    if(track.id==='sql') await text(desktop,'main caption','Результат SQL-запроса');
    console.log('PASS '+track.id+': actual editor, rejected source (no progress), corrected source and decision (new period and metrics)');
  }
  assert.equal(new Set(IDs).size,3);
  await button(desktop,'◇ Мои проекты','.sidebar');
  await button(desktop,'Скачать портфолио JSON','main');
  let portfolioText;
  for(let i=0;i<60&&!portfolioText;i++){
    try {portfolioText=await readFile(join(downloadDir,'SkillTools-portfolio.json'),'utf8');} catch(e) {if(e.code!=='ENOENT')throw e;}
    if(!portfolioText)await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(portfolioText,'The browser created an actual portfolio download');
  const portfolio=JSON.parse(portfolioText);
  assert.deepEqual(portfolio.projects.map(p=>p.direction).sort(),['JavaScript','Python','Аналитика SQL']);
  for(const secret of [email,password,'qa-untrusted-marker','def total','SELECT id'])assert.ok(!portfolioText.includes(secret),'The download contains no account details or source');
  console.log('PASS portfolio file downloads with all three projects and no private source or account details');
  await button(desktop,'♙ Профиль','.topbar');
  await button(desktop,'Выйти','main');
  const phone=await openPage(360,780);
  await assertNoOverflow(phone);
  await auth(phone,'login');
  await text(phone,'main h1',matrix.at(-1).world,{exact:true});
  await assertNoOverflow(phone);
  const kept=await findWorlds(phone);
  assert.deepEqual(new Set(kept.map(w=>w.id)),new Set(IDs));
  assert.deepEqual(kept.map(w=>[w.state.trackId,w.state.period]).sort(),
    matrix.map(t=>[t.id,1]).sort(),'Each campaign persisted independently in the fresh login context');
  await button(phone,'✦ Карта','.mobile-nav');
  await text(phone,'main h2','Сохранённые миры',{exact:true});
  for(const track of matrix) await text(phone,'main button',track.hero);
  await assertNoOverflow(phone);
  assert.deepEqual(errors,[]);
  console.log('PASS all 3 independent careers persisted after another login; 360 px has no horizontal overflow');
} finally {
  for(const context of contextList) await context.close();
  await browser.close();
  await rm(downloadDir,{recursive:true,force:true});
}
