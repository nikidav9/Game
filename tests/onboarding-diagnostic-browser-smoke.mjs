import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {cafeDemoChoices} from '../content/cafe-demo.mjs';
import {initialWorld,advanceWorld} from '../packages/world-engine/marketing.mjs';

const driver=process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const base=process.env.SKILLTOOLS_BASE_URL??'http://localhost:5173';
const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const email='onboard-'+randomUUID()+'@example.test';
const password='SkillTools QA #'+randomUUID();
const maxWait=12000, contexts=[], uncaught=[], reveals=[];
const trial='main section[aria-label="Сохранённая пробная неделя"]';
const practice='main section[aria-label="Практический тренажёр"]';
const diagnostics='main section[aria-label="Диагностика навыков"]';
const storage='skilltools-cafe-trial-v1';
const privateHint='Ищи ограничение времени и причину покупки.';

async function openPage(width=1440) {
  const context=await browser.createBrowserContext();contexts.push(context);
  const page=await context.newPage();page.on('pageerror',err=>uncaught.push(String(err)));
  page.on('request',req=>{
    if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/v1/learning/hints')reveals.push(req);
  });
  await page.setViewport({width,height:width===360?780:1000,isMobile:width===360,hasTouch:width===360});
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
async function credentials(page,kind){
  await page.type('dialog[open] input[name=email]',email);
  await page.type('dialog[open] input[name=password]',password);
  await button(page,kind==='register'?'Зарегистрироваться':'Войти','dialog[open]');
  await page.waitForSelector('dialog[open]',{hidden:true,timeout:maxWait});
}
async function api(page,path,body) {
  return page.evaluate(async (path,body)=>{
    const response=await fetch('/api/v1'+path,body===undefined?{credentials:'include'}:{
      method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    });
    return {status:response.status,data:await response.json()};
  },path,body);
}
async function noOverflow(page) {
  const widths=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  assert.ok(Math.max(...widths.slice(1))<=widths[0]+1,'Horizontal overflow: '+widths.join(' / '));
}
async function matchingControl(page,area,label,control='input') {
  const handle=await page.waitForFunction((area,label,control)=>{
    const row=[...(document.querySelector(area)?.querySelectorAll('label')??[])]
      .find(el=>el.textContent.trim().replace(/\s+/gu,' ')===label);
    return row?.querySelector(control);
  },{timeout:maxWait},area,label,control);
  return handle.asElement();
}
try {
  const owner=await openPage(360);
  assert.equal((await api(owner,'/worlds')).status,401);
  assert.equal(await owner.evaluate(key=>localStorage.getItem(key),storage),null);
  await button(owner,'Играть без регистрации','main');
  await owner.click('main input[name=demo-strategy][value=wide]');
  await button(owner,'Рассчитать неделю','main');
  await text(owner,'main .feedback','Рассчитанный выбор:');
  assert.equal(await owner.evaluate(key=>localStorage.getItem(key),storage),null,'No preservation without explicit click');
  await button(owner,'Сохранить пробную неделю','main');
  await text(owner,'dialog[open] h2','Создать аккаунт',{exact:true});
  const kept=await owner.evaluate(key=>JSON.parse(localStorage.getItem(key)),storage);
  assert.deepEqual(Object.keys(kept).sort(),['choice','localId']);
  assert.equal(kept.choice,'wide');
  await owner.reload({waitUntil:'networkidle0'});
  await text(owner,trial+' h2','Сохранённая пробная неделя',{exact:true});
  await button(owner,'Продолжить перенос',trial);
  await credentials(owner,'register');
  await text(owner,'main h1','Создай своего героя',{exact:true});
  assert.deepEqual((await api(owner,'/worlds')).data,[],'Registration alone must not create or transfer a world');
  await owner.type('main form input[required]:not([type=radio])','Виктор QA');
  await noOverflow(owner);
  await button(owner,'Создать с пробной неделей','main');
  await text(owner,'main [role=status]','Пробная неделя сохранена. Итог пересчитан на сервере.');
  await text(owner,'main .week-badge','Неделя 1',{exact:true});
  await text(owner,'main h2','Итоги недели 1',{exact:true});
  const [confirmed]=(await api(owner,'/worlds')).data;
  assert.equal(confirmed.version,1);
  assert.deepEqual(confirmed.state,JSON.parse(JSON.stringify(advanceWorld(initialWorld(),cafeDemoChoices.find(o=>o.id==='wide').decision))));
  assert.equal(await owner.evaluate(key=>localStorage.getItem(key),storage),null,'Consumed local trial removed');
  const sameReq={trackId:'marketing',profile:{name:'Другой QA',profession:'marketing',campaign:'cafe'},demoChoice:'wide'};
  const replay=await api(owner,'/worlds',sameReq);
  assert.equal(replay.status,201);
  assert.deepEqual(replay.data,confirmed,'Repeating exact demo does not advance, overwrite profile or create another world');
  const attempt=await api(owner,'/worlds',{...sameReq,demoChoice:'nearby'});
  assert.equal(attempt.status,409);
  assert.deepEqual((await api(owner,'/worlds')).data,[confirmed]);
  await noOverflow(owner);
  const fresh=await openPage();
  await button(fresh,'Войти','.topbar');
  await credentials(fresh,'login');
  await text(fresh,'main .week-badge','Неделя 1',{exact:true});
  assert.deepEqual((await api(fresh,'/worlds')).data,[confirmed]);
  console.log('PASS explicit guest Café preservation, opt-in transfer after registration, server recomputation, duplicate safety, fresh login and 360 px');

  await button(fresh,'▥ Навыки','.sidebar');
  await text(fresh,diagnostics+' h2','С чего начать',{exact:true});
  await fresh.select(diagnostics+' select','marketing');
  await fresh.waitForSelector(diagnostics+' form fieldset',{timeout:maxWait});
  const beforeSkills=(await api(fresh,'/learning/progress')).data;
  const beforeEntitlement=(await api(fresh,'/me/entitlements')).data;
  const roleBefore=await fresh.$eval('.status-panel .player-panel small',el=>el.textContent);
  assert.equal(await fresh.$eval(diagnostics+' button[type=submit]',el=>el.disabled),true);
  const useSegment=await matchingControl(fresh,diagnostics,'Сотрудники, которые покупают завтрак по дороге в офис');
  await useSegment.click();await useSegment.dispose();
  assert.equal(await fresh.$eval(diagnostics+' button[type=submit]',el=>el.disabled),true);
  await fresh.type(diagnostics+' input[inputmode=decimal]','80');
  await button(fresh,'Получить рекомендации',diagnostics);
  await text(fresh,diagnostics+' .feedback','Результат по отвеченным заданиям: 100/100.');
  await text(fresh,diagnostics+' .feedback','Ответов: 2 из 5.');
  assert.ok(await fresh.$(diagnostics+' .feedback ul button'),'Diagnostic makes actionable recommendations');
  assert.deepEqual((await api(fresh,'/learning/progress')).data,beforeSkills);
  assert.deepEqual((await api(fresh,'/me/entitlements')).data,beforeEntitlement);
  assert.deepEqual((await api(fresh,'/worlds')).data,[confirmed]);
  assert.equal(await fresh.$eval('.status-panel .player-panel small',el=>el.textContent),roleBefore);
  assert.equal((await api(fresh,'/learning/diagnostics')).data[0].score,100);
  await fresh.setViewport({width:360,height:780});
  await noOverflow(fresh);
  console.log('PASS optional diagnostic accepts two answers, grades and recommends practice but does not award rank, entitlement, mastery or progress');

  const catalog=await api(fresh,'/learning/tasks');
  assert.equal(catalog.status,200,JSON.stringify(catalog.data));
  await fresh.waitForSelector(practice+' option[value=segment-need]',{timeout:maxWait}).catch(async cause=>{
    throw new Error('Practice options unavailable: '+(await fresh.$eval(practice,el=>el.textContent)),{cause});
  });
  assert.equal(catalog.data.find(t=>t.id==='segment-need').hintCount,1);
  assert.ok(!JSON.stringify(catalog.data).includes(privateHint));
  await fresh.select(practice+' select[aria-label="Задача практики"]','segment-need');
  assert.equal(await fresh.$(practice+' ul[aria-label="Открытые подсказки"]'),null);
  assert.equal(reveals.length,0);
  await button(fresh,'Открыть подсказку',practice);
  await text(fresh,practice+' ul[aria-label="Открытые подсказки"] li',privateHint,{exact:true});
  assert.equal(reveals.length,1);
  const answer=await matchingControl(fresh,practice,'Сотрудники, которые покупают завтрак по дороге в офис');
  await answer.click();await answer.dispose();
  await button(fresh,'Проверить ответ',practice);
  await text(fresh,practice+' .feedback','Задача зачтена · 100/100 · с подсказкой');
  assert.deepEqual((await api(fresh,'/worlds')).data,[confirmed]);
  await noOverflow(fresh);
  console.log('PASS private server hint reveals only on demand, graded result discloses hint use; no change to world or 360 px layout');

  if(process.env.TEST_DATABASE_URL) {
    // Fixture is local to the same disposable database; no real user moderation.
    const {makePool}=await import('../apps/api/src/store.mjs');
    const pool=makePool(process.env.TEST_DATABASE_URL);
    const id=randomUUID();
    const reason='Скрытая заметка модератора QA '+id;
    const support=await api(owner,'/support/cases',{subject:'Тест баннера',message:'Синтетическое обращение тестовой учётной записи.',idempotencyKey:randomUUID()});
    assert.equal(support.status,201);
    const me=await api(owner,'/me');
    try {
      const fixture=await pool.query(`
        INSERT INTO skilltools_game_restrictions(id,user_id,case_id,reason,created_at,expires_at)
        SELECT $1,id,$3,$4,now(),now()+interval '1 hour' FROM skilltools_users WHERE id=$2 AND email=$5`,
        [id,me.data.id,support.data.id,reason,email]);
      assert.equal(fixture.rowCount,1);
      const banner='section[aria-label="Ограничение игровых действий"]';
      await owner.reload({waitUntil:'networkidle0'});
      await text(owner,banner+' [role=status]','Игровые действия временно ограничены до');
      assert.ok(await owner.$(banner+' time[datetime]'));
      assert.ok(!(await owner.$eval(banner,el=>el.textContent)).includes(reason));
      const blocked=await api(owner,'/worlds/'+confirmed.id+'/advance',{
        decision:cafeDemoChoices[0].decision,expectedVersion:confirmed.version,idempotencyKey:randomUUID(),
      });
      assert.equal(blocked.status,403);
      assert.equal(blocked.data.code,'GAME_RESTRICTED');
      assert.ok(!JSON.stringify(blocked.data).includes(reason));
      await button(owner,'Открыть поддержку',banner);
      await text(owner,'main section[aria-label="Мои обращения"] h2','Поддержка SkillTools',{exact:true});
      await text(owner,'main .chapter-list li','Тест баннера');
      await noOverflow(owner);
      await pool.query('UPDATE skilltools_game_restrictions SET revoked_at=clock_timestamp() WHERE id=$1',[id]);
      assert.deepEqual((await api(owner,'/me/game-restriction')).data,{restriction:null});
      await owner.reload({waitUntil:'networkidle0'});
      await text(owner,'main .week-badge','Неделя 1',{exact:true});
      assert.equal(await owner.$(banner),null);
      assert.deepEqual((await api(owner,'/worlds')).data,[confirmed]);
      console.log('PASS seeded moderation banner shows expiry not private reason, blocks write and offers support at 360 px; revoke hides banner');
    } finally {
      await pool.query('DELETE FROM skilltools_game_restrictions WHERE id=$1',[id]);
      await pool.end();
    }
  }
  assert.deepEqual(uncaught,[]);
} finally {
  for(const context of contexts)await context.close();
  await browser.close();
}
