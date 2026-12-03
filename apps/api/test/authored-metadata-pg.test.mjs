import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createAdmin,validateContentGraph} from '../src/admin.mjs';
import {createApi} from '../src/http.mjs';
import {createExperience} from '../src/experience.mjs';
import {createCheckpoints} from '../src/checkpoints.mjs';
import {makePool,migrate,postgresStore} from '../src/store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';
import {initialPublishedWorld} from '../../../packages/published-worlds/index.mjs';

const db=process.env.TEST_DATABASE_URL;
const graphFor=(label='Первая',ending='Архив завершён')=>({
  entry:'opening',
  npcs:[{id:'mentor',name:'Мира',role:'Куратор архива'},{id:'auditor',name:label+' ревизор'}],
  items:[{id:'pass',title:'Пропуск',initial:2},{id:'spare',title:'Запас',initial:9999},{id:'constructor',title:'Редкий знак',initial:0}],
  skills:[{id:'audit',title:'Аудит'}],
  nodes:[
    {id:'opening',title:'Вход',body:'Подготовь материалы.',npcId:'mentor',brief:'Нужно открыть архив.',
      chapterLabel:label+' глава',itemEffects:{pass:1,constructor:0},next:['review','fallback','end'],
      requirements:{end:{itemId:'constructor',min:1}}},
    {id:'review',title:'Проверка',body:'Сверь журнал.',npcId:'mentor',chapterLabel:'Документы',
      itemEffects:{pass:-1000,spare:1000,constructor:1},skills:['audit'],next:['opening','end']},
    {id:'end',title:'Финал',body:ending,npcId:'auditor',brief:'Подведи итоги.',itemEffects:{pass:1},terminal:true},
    {id:'fallback',title:'Доступный финал',terminal:true}
  ]
});
const initial=graph=>initialPublishedWorld({revisionId:randomUUID(),slug:'authored-parity',title:'Проверка',revision:1,graph});
function mutate(transform) {
  const graph=graphFor();
  transform(graph);
  return graph;
}
const checks=[
  [/не больше 200 записей/,g=>{g.npcs={mentor:{name:'Мира'}};}],
  [/Повторяется персонаж/,g=>{g.npcs.push({...g.npcs[0]});}],
  [/Некорректный персонаж/,g=>{g.npcs[0].role=' ';}],
  [/неизвестного персонажа/,g=>{g.nodes[0].npcId='missing';}],
  [/Название главы/,g=>{g.nodes[0].chapterLabel='ы'.repeat(121);}],
  [/Бриф узла/,g=>{g.nodes[0].brief='x'.repeat(1201);}],
  [/Некорректный предмет/,g=>{g.items[0].initial=-1;}],
  [/Некорректный предмет/,g=>{g.items[0].initial=10001;}],
  [/Некорректный предмет/,g=>{delete g.items[0].initial;}],
  [/Повторяется предмет/,g=>{g.items.push({...g.items[0]});}],
  [/неизвестный предмет/,g=>{g.nodes[1].itemEffects.unknown=2;}],
  [/неизвестный предмет/,g=>{delete g.items;}],
  [/должны быть объектом/,g=>{g.nodes[1].itemEffects=[1,2];}],
  [/должны быть объектом/,g=>{g.nodes[1].itemEffects=new Date();}],
  [/должно быть целым/,g=>{g.nodes[1].itemEffects.pass=-1001;}],
  [/должно быть целым/,g=>{g.nodes[1].itemEffects.pass=0.25;}],
  [/Некорректный сюжетный узел/,g=>{g.nodes[1].script='doSomething()';}]
];

test('editor and published engine agree on authored chapter, character and inventory schema',()=>{
  const graph=graphFor();
  assert.deepEqual(validateContentGraph(graph),[]);
  assert.equal(initial(graph).episode.chapterLabel,'Первая глава');
  const compatible=mutate(g=>{
    g.nodes[0].brief='';
    g.items[1].initial=10_000;
    g.nodes[1].itemEffects.pass=0;
  });
  assert.deepEqual(validateContentGraph(compatible),[]);
  assert.doesNotThrow(()=>initial(compatible));
  for (const [pattern,transform] of checks) {
    const bad=mutate(transform);
    assert.match(validateContentGraph(bad).join(' '),pattern);
    assert.throws(()=>initial(bad),RangeError);
  }
  const old={entry:'start',nodes:[{id:'start',title:'Прежний финал',terminal:true}],skills:[]};
  assert.deepEqual(validateContentGraph(old),[]);
  assert.doesNotThrow(()=>initial(old));
});

test('authored metadata HTTP + PostgreSQL: review and publish, player effects, immutable revision across archive/republication',{
  timeout:20_000,skip:!db&&'Укажи TEST_DATABASE_URL для интеграционного PostgreSQL'
},async t=>{
  const pool=makePool(db);
  const scope='extras-'+randomUUID();
  await migrate(pool);
  const store=postgresStore(pool);
  const server=createApi({store,engine,admin:createAdmin(pool),experience:createExperience(pool),checkpoints:createCheckpoints(pool)});
  t.after(async()=>{
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    await pool.query('DELETE FROM skilltools_users WHERE email LIKE $1',[scope+'%']).catch(()=>{});
    await pool.query('DELETE FROM skilltools_admin_audit WHERE revision_id IN (SELECT id FROM skilltools_content_revisions WHERE slug=$1)',[scope]).catch(()=>{});
    await pool.query('DELETE FROM skilltools_content_revisions WHERE slug=$1',[scope]).catch(()=>{});
    await pool.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const req=async(method,path,body,cookie,status=200)=>{
    const headers=cookie?{cookie}:{};
    if(method!=='GET')headers.origin=origin;
    if(body!==undefined)headers['content-type']='application/json';
    const response=await fetch(origin+'/api/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const data=response.status===204?null:await response.json();
    assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(data));
    return {data,cookie:response.headers.getSetCookie()[0]?.split(';')[0]};
  };
  const make=async(role)=>{
    const {data,cookie}=await req('POST','/auth/register',{email:scope+'-'+role+'@example.com',password:'authored isolated fixture'},undefined,201);
    if(role!=='user')await pool.query('UPDATE skilltools_users SET role=$2 WHERE id=$1',[data.id,role]);
    return cookie;
  };
  const editor=await make('content_editor'),reviewer=await make('reviewer'),admin=await make('administrator'),player=await make('user');
  const path='/admin/content';
  const create=(graph,title)=>req('POST',path,{slug:scope,title,graph},editor,201);
  const transition=(draft,action,version,actor,status=200)=>req('POST',path+'/'+draft.id+'/'+action,
    {expectedVersion:version},actor,status);
  const start=(revisionId,status=201)=>req('POST','/worlds',{trackId:'authored',revisionId,profile:{name:'Игрок'}},player,status);
  const turn=(world,optionId,status=200,extra={})=>req('POST','/worlds/'+world.id+'/advance',{
    expectedVersion:world.version,idempotencyKey:randomUUID(),decision:{optionId,...extra}},player,status);
  const catalogue=()=>req('GET','/campaigns/published');
  const noAuthorData=value=>assert.doesNotMatch(JSON.stringify(value),/graphSnapshot|graphHash|itemEffects|"requirements"/);

  const graph=graphFor();
  const invalid=mutate(g=>{g.nodes[0].npcId='removed';g.nodes[1].itemEffects.pass=1001;});
  const validation=(await req('POST',path+'/validate',{graph:invalid},editor)).data;
  assert.equal(validation.valid,false);
  assert.match(validation.issues.join(' '),/неизвестного персонажа/);
  assert.match(validation.issues.join(' '),/должно быть целым/);
  await req('POST',path,{slug:scope,title:'Неверная',graph:invalid},editor,400);
  const allGated=mutate(g=>{
    g.nodes[0].requirements.fallback={itemId:'constructor',min:1};
    g.nodes[1].requirements={end:{itemId:'constructor',min:1}};
  });
  const denied=(await req('POST',path+'/validate',{graph:allGated},editor)).data;
  assert.equal(denied.valid,false);
  assert.match(denied.issues.join(' '),/путь до финала без условий/);
  await req('POST',path,{slug:scope,title:'Тупик',graph:allGated},editor,400);
  const draft=(await create(graph,'Первая редакция')).data;
  assert.equal(draft.status,'draft');
  assert.deepEqual(draft.graph.npcs,graph.npcs);
  assert.deepEqual(draft.graph.items,graph.items);
  await req('PATCH',path+'/'+draft.id,{title:'Неверная',graph:invalid,expectedVersion:0},editor,400);
  await req('GET',path+'/'+draft.id,undefined,player,403);
  await start(draft.id,404);
  assert.equal((await catalogue()).data.some(row=>row.revisionId===draft.id),false);
  assert.equal((await transition(draft,'submit',0,editor)).data.status,'submitted');
  await transition(draft,'approve',1,editor,403);
  assert.equal((await transition(draft,'approve',1,reviewer)).data.status,'approved');
  assert.equal((await transition(draft,'publish',2,admin)).data.status,'published');
  let old=(await start(draft.id)).data;
  noAuthorData(old);
  assert.equal(old.state.revisionId,draft.id);
  assert.equal(old.state.episode.npc,'Мира');
  assert.equal(old.state.episode.npcRole,'Куратор архива');
  assert.equal(old.state.episode.brief,'Нужно открыть архив.');
  assert.equal(old.state.episode.chapterLabel,'Первая глава');
  assert.deepEqual(old.state.inventory.map(i=>[i.id,i.count]),[['pass',3],['spare',9999],['constructor',0]]);
  const locked=old.state.episode.choices.find(choice=>choice.id==='end');
  assert.equal(locked.locked,true);
  assert.deepEqual(locked.requirement,{itemId:'constructor',title:'Редкий знак',min:1,count:0});
  assert.equal(Object.hasOwn(old.state.episode.choices.find(choice=>choice.id==='fallback'),'locked'),false);
  assert.doesNotMatch(JSON.stringify(old),/Первая ревизор|Архив завершён/);
  await turn(old,'review',400,{itemEffects:{pass:9000}});
  assert.match((await turn(old,'end',400)).data.error,/переход закрыт/);
  assert.equal((await req('GET','/worlds/'+old.id,undefined,player)).data.version,0);
  old=(await turn(old,'review')).data;
  assert.deepEqual(old.state.report.inventoryChanges.map(i=>[i.id,i.delta,i.count]),
    [['pass',-3,0],['spare',1,10000],['constructor',1,1]]);
  const fork=(await req('POST','/worlds/'+old.id+'/restore',{version:1},player,201)).data;
  assert.equal(fork.state.revisionId,draft.id);
  assert.deepEqual(fork.state.inventory,old.state.inventory);
  noAuthorData(fork);
  old=(await turn(old,'opening')).data;
  assert.deepEqual(old.state.report.inventoryChanges,[]);
  assert.equal(old.state.episode.choices.find(choice=>choice.id==='end').locked,false);
  old=(await turn(old,'review')).data;
  assert.deepEqual(old.state.report.inventoryChanges,[]);

  const second=graphFor('Вторая','Новое завершение');
  second.npcs[0].name='Другой куратор';
  second.items[0].initial=9;
  second.nodes[2].itemEffects.pass=5;
  second.nodes[0].requirements.end.min=2;
  second.nodes[1].itemEffects.constructor=2;
  assert.equal((await transition(draft,'archive',3,admin)).data.status,'archived');
  const replacement=(await create(second,'Вторая редакция')).data;
  await transition(replacement,'submit',0,editor);
  await transition(replacement,'approve',1,reviewer);
  await transition(replacement,'publish',2,admin);
  assert.deepEqual((await catalogue()).data.filter(item=>item.slug===scope).map(item=>item.revisionId),[replacement.id]);
  await start(draft.id,404);
  const current=(await start(replacement.id)).data;
  assert.equal(current.state.episode.npc,'Другой куратор');
  assert.equal(current.state.episode.chapterLabel,'Вторая глава');
  assert.equal(current.state.inventory[0].count,10);
  assert.equal(current.state.episode.choices.find(choice=>choice.id==='end').requirement.min,2);
  old=(await turn(old,'opening')).data;
  assert.equal(old.state.episode.choices.find(choice=>choice.id==='end').requirement.min,1);
  assert.equal(old.state.episode.choices.find(choice=>choice.id==='end').locked,false);
  old=(await turn(old,'end')).data;
  assert.equal(old.state.status,'complete');
  assert.equal(old.state.revisionId,draft.id);
  assert.equal(old.state.episode.npc,'Первая ревизор');
  assert.equal(old.state.episode.npcRole,null);
  assert.equal(old.state.episode.lesson,'Архив завершён');
  assert.deepEqual(old.state.report.inventoryChanges.map(i=>[i.id,i.delta,i.count]),[['pass',1,1]]);
  noAuthorData(old);
  noAuthorData((await req('GET','/worlds',undefined,player)).data);
  noAuthorData((await req('POST','/me/export',undefined,player)).data);
});
