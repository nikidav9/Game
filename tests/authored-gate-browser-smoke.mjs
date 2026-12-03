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
const suffix=randomUUID(), ownerEmail='gate-author-'+suffix+'@example.test';
const reviewerEmail='gate-reviewer-'+suffix+'@example.test', playerEmail='gate-player-'+suffix+'@example.test';
const password='SkillTools QA #'+suffix;
const slug='gate-'+suffix, title='Проверка условий QA '+suffix.slice(0,8);
const npcName='Ирина Тест', npcRole='Координатор';
const itemTitle='Пломба для коробки', brief='Проверь склад и возьми только нужное.';
const chapterTitle='Глава 1: Подготовка';
const admin='main section[aria-label="Контентный кабинет"]';
const edit=admin+' section[aria-label="Редактор сценария"]';
const graph=edit+' [aria-label="Визуальный редактор графа"]';
const story={
  entry:'opening',skills:[],
  nodes:[
    {id:'opening',title:'Получить бриф',body:'Проверь заказ.',next:['review','priority']},
    {id:'review',title:'Осмотреть склад',body:'Используй списки.',next:['opening','end']},
    {id:'end',title:'Закрыть смену',body:'Всё готово.',terminal:true},
    {id:'priority',title:'Приоритетный маршрут',body:'Доступ по пломбам.',terminal:true},
  ],
};
const browser=await driver.default.launch({
  executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage'],
});
const maxWait=12000, contexts=[], uncaught=[];
async function openPage(){
  const context=await browser.createBrowserContext();contexts.push(context);
  const page=await context.newPage();page.on('pageerror',err=>uncaught.push(String(err)));
  await page.setViewport({width:360,height:780,isMobile:true,hasTouch:true});
  await page.goto(base,{waitUntil:'networkidle0'});
  return page;
}
async function button(page,label,region='body'){
  const match=await page.waitForFunction((label,region)=>{
    const normalize=s=>s.trim().replace(/\s+/gu,' ');
    return [...(document.querySelector(region)?.querySelectorAll('button')??[])].find(el=>
      el.getClientRects().length&&!el.disabled&&(normalize(el.textContent??'')===label||el.getAttribute('aria-label')===label));
  },{timeout:maxWait},label,region).catch(e=>{throw new Error('Button unavailable: '+label,{cause:e});});
  await match.asElement().evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));
  await match.asElement().click();await match.dispose();
}
async function text(page,query,part,{exact=false}={}) {
  await page.waitForFunction((q,t,exact)=>[...document.querySelectorAll(q)].some(el=>{
    const current=el.textContent?.trim().replace(/\s+/gu,' ')??'';
    return exact?current===t:current.includes(t);
  }),{timeout:maxWait},query,part,exact).catch(e=>{throw new Error('Missing: '+query+' → '+part,{cause:e});});
}
async function input(page,selector,value){
  await page.focus(selector);
  await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
  await page.keyboard.sendCharacter(value);
}
async function field(page,region,label,kind='input'){
  const handle=await page.waitForFunction((region,label,kind)=>{
    const labels=[...(document.querySelector(region)?.querySelectorAll('label')??[])];
    return [...(document.querySelector(region)?.querySelectorAll(kind)??[])].find(el=>el.getAttribute('aria-label')===label)
      ?? labels.find(el=>el.firstChild?.textContent?.trim().startsWith(label)&&el.querySelector(kind))?.querySelector(kind);
  },{timeout:maxWait},region,label,kind).catch(e=>{throw new Error('Field unavailable: '+label,{cause:e});});
  return handle.asElement();
}
async function editLabel(page,region,label,value,kind='input'){
  const handle=await field(page,region,label,kind);
  await handle.focus();
  await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
  await page.keyboard.sendCharacter(value);
  await handle.dispose();
}
async function pick(page,region,label,value){
  const handle=await field(page,region,label,'select');
  const choice=await handle.evaluate((select,value)=>[...select.options]
    .find(o=>o.value===value||o.textContent?.includes(value))?.value??null,value);
  assert.notEqual(choice,null,'Option unavailable: '+label+' → '+value);
  assert.deepEqual(await handle.select(choice),[choice]);
  await handle.dispose();
  return choice;
}
async function noOverflow(page,where){
  const value=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);
  assert.ok(Math.max(...value.slice(1))<=value[0]+1,where+' horizontal overflow: '+value.join(' / '));
}
async function get(page,path){
  return page.evaluate(async path=>{
    const res=await fetch('/api/v1'+path,{credentials:'include'});
    return {status:res.status,data:await res.json()};
  },path);
}
async function signup(page,address,role='user'){
  await button(page,'Начать приключение','main');
  await page.type('dialog[open] input[name=email]',address);
  await page.type('dialog[open] input[name=password]',password);
  await button(page,'Зарегистрироваться','dialog[open]');
  await page.waitForSelector('dialog[open]',{hidden:true,timeout:maxWait});
  if(role!=='user') {
    const changed=await pool.query('UPDATE skilltools_users SET role=$1 WHERE email=$2',[role,address]);
    assert.equal(changed.rowCount,1,'Role fixture in isolated test DB');
    await page.reload({waitUntil:'networkidle0'});
  }
}
async function settings(page){
  await button(page,'Настройки','.mobile-nav');
  await text(page,admin+' h2','Контентный кабинет',{exact:true});
}
async function transition(page,label){
  await button(page,label,edit);
  await button(page,'Подтвердить',edit);
  await text(page,admin+' [role=status]',label==='Опубликовать'?'Опубликовано.':'Статус версии обновлён.');
}
async function selectAuthorRevision(page){
  const result=await page.waitForFunction((root,title)=>[...(document.querySelector(root)?.querySelectorAll('ul li button')??[])]
    .find(el=>el.querySelector('b')?.textContent?.trim()===title&&!el.disabled),{timeout:maxWait},admin,title);
  await result.asElement().click();await result.dispose();
  await text(page,edit+' h3',title,{exact:true});
}
async function choosePlayerAction(page,nextId,period){
  await page.click('main input[name=authored-option][value='+nextId+']');
  await button(page,'Принять решение','main');
  await text(page,'main .week-badge','Ход '+period,{exact:true});
}
try {
  const author=await openPage();
  await signup(author,ownerEmail,'content_editor');
  await settings(author);
  await button(author,'Новый черновик',admin);
  await input(author,edit+' input[name=slug]',slug);
  await input(author,edit+' input[name=title]',title);
  await button(author,'Исходный JSON',edit);
  await input(author,edit+' textarea[name=graph]',JSON.stringify(story));
  await button(author,'Визуальный редактор',edit);
  await text(author,graph+' legend','Узлы сценария',{exact:true});

  // Visual-only edits for the new features; the JSON above defines only structure.
  // Labels below mirror the author UI's accessible labels.
  await button(author,'Добавить персонажа',graph);
  await editLabel(author,graph,'Имя персонажа',npcName);
  await editLabel(author,graph,'Роль персонажа',npcRole);
  await button(author,'Добавить предмет',graph);
  await editLabel(author,graph,'Название предмета',itemTitle);
  await editLabel(author,graph,'Начальное количество','4');
  await pick(author,graph,'Редактируемый узел','opening');
  await editLabel(author,graph,'Метка главы',chapterTitle);
  await editLabel(author,graph,'Бриф эпизода',brief,'textarea');
  await pick(author,graph,'Персонаж узла',npcName);
  await editLabel(author,graph,'Изменение: '+itemTitle,'-1');
  await pick(author,graph,'Редактируемый узел','review');
  await editLabel(author,graph,'Изменение: '+itemTitle,'2');
  await pick(author,graph,'Редактируемый узел','opening');
  await pick(author,graph,'Переход к узлу','priority');
  await pick(author,graph,'Предмет для перехода',itemTitle);
  await editLabel(author,graph,'Минимум предметов','0');
  assert.equal(await author.$$eval(graph+' button',buttons=>buttons.find(el=>el.textContent?.trim()==='Установить условие')?.disabled),true);
  await editLabel(author,graph,'Минимум предметов','5');
  await button(author,'Установить условие',graph);
  await button(author,'Убрать: Переходы из узла — Приоритетный маршрут (priority)',graph);
  await button(author,'Исходный JSON',edit);
  const removed=JSON.parse(await author.$eval(edit+' textarea[name=graph]',e=>e.value));
  assert.equal(removed.nodes.find(n=>n.id==='opening').requirements,undefined,'removing edge also removes its condition');
  await button(author,'Визуальный редактор',edit);
  await pick(author,graph,'Добавить переход','priority');
  await button(author,'Добавить переход',graph);
  await pick(author,graph,'Переход к узлу','priority');
  await pick(author,graph,'Предмет для перехода',itemTitle);
  await editLabel(author,graph,'Минимум предметов','5');
  await button(author,'Установить условие',graph);
  await editLabel(author,graph,'Идентификатор предмета','seal');
  await button(author,'Изменить идентификатор предмета',graph);
  await pick(author,graph,'Редактируемый узел','priority');
  await editLabel(author,graph,'Идентификатор узла','expedite');
  await button(author,'Изменить идентификатор узла',graph);
  const preview=edit+' .st-admin-preview';
  await author.$$eval(preview+' summary',els=>els.find(el=>el.textContent?.trim()==='Пробное прохождение')?.click());
  await text(author,preview,'Недоступно. «'+itemTitle+'»: нужно 5, есть 3.');
  assert.equal(await author.$$eval(preview+' button',els=>els.find(e=>e.textContent?.trim()==='Перейти: Приоритетный маршрут')?.disabled),true);
  await button(author,'Перейти: Осмотреть склад',preview);
  await button(author,'Перейти: Получить бриф',preview);
  await text(author,preview,'«'+itemTitle+'»: нужно 5, есть 5.');
  assert.equal(await author.$$eval(preview+' button',els=>els.find(e=>e.textContent?.trim()==='Перейти: Приоритетный маршрут')?.disabled),false);
  await button(author,'Начать пробу заново',preview);
  await text(author,preview,'Недоступно. «'+itemTitle+'»: нужно 5, есть 3.');

  await noOverflow(author,'new editor controls');
  await button(author,'Проверить граф',edit);
  await text(author,admin+' [role=status]','Сюжетный граф прошёл проверку на сервере.');
  await button(author,'Сохранить черновик',edit);
  await text(author,admin+' [role=status]','Черновик сохранён.');
  const stored=(await get(author,'/admin/content')).data;
  const revision=(Array.isArray(stored)?stored:stored.items).find(r=>r.slug===slug);
  assert.ok(revision);
  const detail=(await get(author,'/admin/content/'+revision.id)).data;
  assert.equal(detail.graph.npcs[0].name,npcName);
  assert.equal(detail.graph.npcs[0].role,npcRole);
  const itemId=detail.graph.items[0].id;
  assert.match(itemId,/^[a-z0-9_-]+$/iu);
  assert.deepEqual(detail.graph.items[0],{id:itemId,title:itemTitle,initial:4});
  assert.equal(detail.graph.nodes[0].npcId,detail.graph.npcs[0].id);
  assert.equal(detail.graph.nodes[0].brief,brief);
  assert.equal(detail.graph.nodes[0].chapterLabel,chapterTitle);
  assert.equal(detail.graph.nodes[0].itemEffects[itemId],-1);
  assert.equal(detail.graph.nodes[1].itemEffects[itemId],2);
  assert.equal(itemId,'seal');
  assert.deepEqual(detail.graph.nodes[0].requirements,{expedite:{itemId:'seal',min:5}});
  assert.equal(detail.graph.nodes[3].id,'expedite');
  await transition(author,'Отправить на проверку');
  assert.ok(!(await author.$$eval(edit+' button',els=>els.some(el=>el.textContent?.trim()==='Одобрить'))),'Editor cannot self-approve');
  const reviewer=await openPage();
  await signup(reviewer,reviewerEmail,'administrator');
  await settings(reviewer);
  await selectAuthorRevision(reviewer);
  await transition(reviewer,'Одобрить');
  await transition(reviewer,'Опубликовать');
  await noOverflow(reviewer,'publisher review');
  console.log('PASS real mobile visual graph authoring, persisted fields, separate approval and publishing');

  const player=await openPage();
  await signup(player,playerEmail);
  await button(player,'✦ Карта','.mobile-nav');
  await button(player,'Открыть авторские сценарии','main');
  await text(player,'main h2',title,{exact:true});
  await button(player,'Выбрать сценарий','main');
  await player.type('main form input[required]','Игрок QA');
  await button(player,'Начать сценарий','main');
  await text(player,'main h1',title,{exact:true});
  await text(player,'main','Ирина Тест · Координатор');
  await text(player,'main',chapterTitle);
  await text(player,'main',brief);
  await text(player,'main h2','Инвентарь',{exact:true});
  const [started]=(await get(player,'/worlds')).data;
  assert.equal(started.state.inventory[0].count,3);
  assert.deepEqual(started.state.initialInventoryChanges,[{id:itemId,title:itemTitle,delta:-1,count:3}]);
  const gate='main input[name=authored-option][value=expedite]';
  assert.equal(await player.$eval(gate,e=>e.disabled),true);
  assert.equal(await player.$eval('main input[name=authored-option][value=review]',e=>e.disabled),false);
  await text(player,'main','Недоступно. «'+itemTitle+'»: нужно 5, есть 3.');
  const rejected=await player.evaluate(async ({id,version,key})=>{
   const res=await fetch('/api/v1/worlds/'+id+'/advance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({decision:{optionId:'expedite'},expectedVersion:version,idempotencyKey:key})});
   return res.status;
  },{id:started.id,version:started.version,key:randomUUID()});
  assert.equal(rejected,400);
  assert.equal((await get(player,'/worlds/'+started.id)).data.version,started.version);
  await player.click('main input[name=authored-option][value=review]');
  await button(player,'Поставить кампанию на паузу','main');
  await text(player,'main h2','Мир на паузе',{exact:true});
  await text(player,'main','Кампания на паузе. Выбрать ветку можно');
  assert.equal(await player.$$eval('main button',buttons=>buttons.find(el=>el.textContent?.trim()==='Принять решение')?.disabled),true);
  assert.equal(await player.$eval('main input[name=authored-option][value=review]',e=>e.checked),true);
  await button(player,'Возобновить кампанию','main');
  await text(player,'main h2','Управление кампанией',{exact:true});
  assert.equal(await player.$eval('main input[name=authored-option][value=review]',e=>e.checked),true);

  await choosePlayerAction(player,'review',1);
  await text(player,'main','Инвентарь изменился:');
  await text(player,'main',itemTitle);
  let snapshot=(await get(player,'/worlds/'+started.id)).data;
  assert.deepEqual(snapshot.state.history[0].inventoryChanges,[{id:itemId,title:itemTitle,delta:2,count:5}]);
  assert.equal(snapshot.state.inventory[0].count,5);
  await choosePlayerAction(player,'opening',2);
  assert.equal(await player.$eval(gate,e=>e.disabled),false);
  await text(player,'main','«'+itemTitle+'»: нужно 5, есть 5.');
  await choosePlayerAction(player,'review',3);
  snapshot=(await get(player,'/worlds/'+started.id)).data;
  assert.equal(snapshot.state.inventory[0].count,5,'Loop must not spend or farm items again');
  assert.deepEqual(snapshot.state.history[0].inventoryChanges,[]);
  await choosePlayerAction(player,'opening',4);
  await choosePlayerAction(player,'expedite',5);
  await text(player,'main h2','Приоритетный маршрут',{exact:true});
  await noOverflow(player,'player world');
  await player.reload({waitUntil:'networkidle0'});
  await text(player,'main .week-badge','Ход 5',{exact:true});
  assert.equal((await get(player,'/worlds/'+started.id)).data.state.inventory[0].count,5);
  assert.deepEqual(uncaught,[]);
  console.log('PASS condition editing from visual UI, edge/item/destination reference updates, preview locks, persisted publishing, locked API rejection, ordinary path and unlocked branch, pause/resume preserves selection, inventory not consumed, 360 px');
} finally {
  for(const context of contexts)await context.close();
  await browser.close();
  // Remove only synthetic users. Published revision and audit remain on the disposable DB.
  await pool.query('DELETE FROM skilltools_users WHERE email=ANY($1)',[[ownerEmail,reviewerEmail,playerEmail]]);
  await pool.end();
}
