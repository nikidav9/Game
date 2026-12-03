import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const driver = process.env.PUPPETEER_ENTRY
  ? await import(pathToFileURL(resolve(process.env.PUPPETEER_ENTRY)))
  : await import('puppeteer-core');
const base = process.env.SKILLTOOLS_BASE_URL ?? 'http://localhost:5173';
const browser = await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const email = 'smoke-' + randomUUID() + '@example.test';
const name = 'Северный Следопыт';
const password = 'Smoke#' + randomUUID();
const errors = [];
const contexts = [];
const target = (t, region = 'body') => [t, region];
async function click(page, [label, region]) {
  const match = await page.waitForFunction((wanted, scope) => {
    const normalize = s => s.replace(/\s+/g,' ').trim();
    return [...(document.querySelector(scope)?.querySelectorAll('button') ?? [])]
      .find(b => b.getClientRects().length && !b.disabled && (
        normalize(b.textContent ?? '') === wanted || b.getAttribute('aria-label') === wanted));
  }, {timeout:8000}, label, region).catch(e=>{throw new Error('Button unavailable: '+label,{cause:e});});
  await match.asElement().click();
  await match.dispose();
}
async function heading(page, label, region) {
  await page.waitForFunction((str, scope) =>
    [...(document.querySelector(scope)?.querySelectorAll('h1,h2') ?? [])].some(el => el.textContent?.trim()===str),
  {timeout:8000},label,region).catch(e=>{throw new Error('Heading missing: '+label,{cause:e});});
}
async function select(page, label, value) {
  const element = await page.waitForFunction(label =>
    [...document.querySelectorAll('dialog[open] label')].find(el=>el.firstChild?.textContent?.trim()===label)?.querySelector('select'),
  {timeout:8000},label);
  assert.deepEqual(await element.asElement().select(value),[value]);
  await element.dispose();
}
async function account(page, kind) {
  const modal = 'dialog[open]';
  await heading(page,kind === 'register'?'Создать аккаунт':'Вход в SkillTools',modal);
  await page.type(modal+' input[name=email]',email);
  await page.type(modal+' input[name=password]',password);
  await click(page,target(kind === 'register'?'Зарегистрироваться':'Войти',modal));
}
async function makePage(width, height) {
  const context = await browser.createBrowserContext();
  contexts.push(context);
  const page = await context.newPage();
  page.on('pageerror',e=>errors.push(String(e)));
  await page.setViewport({width,height,isMobile:width===360,hasTouch:width===360});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.goto(base,{waitUntil:'networkidle0'});
  return page;
}
const assertNoOverflow=async (page,where) => {
  const sizes = await page.evaluate(()=>({
    viewport:document.documentElement.clientWidth,
    root:document.documentElement.scrollWidth,
    body:document.body.scrollWidth,
  }));
  assert.ok(Math.max(sizes.root,sizes.body)<=sizes.viewport+1,
    where+': horizontal overflow '+JSON.stringify(sizes));
};
const weekBadge = '.week-badge';
const waitWeek = (page,index)=>page.waitForFunction((sel,index)=>
  document.querySelector(sel)?.textContent?.trim()==='Неделя '+index,{},weekBadge,index);
try {
  const desktop = await makePage(1440,1000);
  await click(desktop,target('Начать приключение','main'));
  await account(desktop,'register');
  await heading(desktop,'Выбери профессию','main');
  await click(desktop,target('Выбрать профессию','main'));
  await click(desktop,target('Выбрать вакансию','main'));
  await heading(desktop,'Создай своего героя','main');
  await desktop.type('main form input[required]',name);
  await click(desktop,target('Начать работу','main'));
  await heading(desktop,'Кофейня «Зерно»','main');
  await waitWeek(desktop,0);
  const appearanceBefore = await desktop.$eval('main .scene-wrap svg',el=>el.innerHTML);
  await click(desktop,target('Поговорить с наставником','dialog[open]'));
  await heading(desktop,'Кот-наставник','dialog[open]');
  await click(desktop,target('Изучить район','dialog[open]'));
  await heading(desktop,'Карта района','dialog[open]');
  await click(desktop,target('Составить кампанию','dialog[open]'));
  await select(desktop,'Аудитория','neighbors');
  await select(desktop,'Канал продвижения','local');
  await select(desktop,'Предложение','quality');
  await select(desktop,'Удержание','loyalty');
  await click(desktop,target('Запустить игровую неделю','dialog[open]'));
  await waitWeek(desktop,1);
  await heading(desktop,'Итоги недели 1','main');
  const appearanceAfter = await desktop.$eval('main .scene-wrap svg',el=>el.innerHTML);
  assert.notEqual(appearanceBefore,appearanceAfter,'The actual scene should visually change after a meaningful play.');
  await click(desktop,target('Полный финансовый отчёт','main'));
  await heading(desktop,'Касса · финансы','dialog[open]');
  assert.match(await desktop.$eval('dialog[open]',el=>el.textContent),/ROAS/);
  await click(desktop,target('Закрыть окно','dialog[open]'));
  await desktop.reload({waitUntil:'networkidle0'});
  await waitWeek(desktop,1);
  await click(desktop,target('♙ Профиль','.topbar'));
  await click(desktop,target('Выйти','main'));
  await heading(desktop,'Осваивай профессии. Создавай свой мир','main');

  const phone = await makePage(360,780);
  await assertNoOverflow(phone,'mobile landing');
  await click(phone,target('Войти','.topbar'));
  await account(phone,'login');
  await waitWeek(phone,1);
  await heading(phone,'Итоги недели 1','main');
  assert.match(await phone.$eval('.status-panel',el=>el.textContent),/Северный Следопыт/);
  await assertNoOverflow(phone,'mobile loaded world');
  await click(phone,target('Полный финансовый отчёт','main'));
  await assertNoOverflow(phone,'mobile financial dialog');
  await click(phone,target('Закрыть окно','dialog[open]'));
  assert.deepEqual(errors,[],'No uncaught browser errors');
  console.log('PASS: signup → hero/job → owner/mentor/district → decision → visible world change and report → reload → logout → new-context 360 px login and persisted world');
} finally {
  for (const context of contexts) await context.close();
  await browser.close();
}
