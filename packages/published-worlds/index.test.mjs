import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUBLISHED_HISTORY_LIMIT, initialPublishedWorld, advancePublishedWorld, publicPublishedWorld,
  persistPublishedWorld, rehydratePublishedWorld,
} from './index.mjs';
import {validateContentGraph} from '../../apps/api/src/admin.mjs';

const revisionId = '2b12dfa9-e932-44b9-80a6-b3bfe9ebf11a';
const newRevisionId = 'c3adc074-a046-4e51-8569-1981563a1c8b';
const graph = () => ({
  entry:'brief',skills:[
    {id:'budget',title:'Распределение бюджета',requires:['audience']},
    {id:'audience',title:'Изучение аудитории'},
  ],
  nodes:[
    {id:'brief',title:'Задача клиента',body:'Клиенту нужно больше заявок.',next:['expensive','research']},
    {id:'expensive',title:'Тест бюджета',body:'Дорогие показы оказались бесполезными.',next:['brief','research','close'],
      skills:['budget']},
    {id:'research',title:'Проверить спрос',body:'Собери выборку по покупателям.',next:['success','expensive'],skills:['audience']},
    {id:'success',title:'План принят',body:'Клиент выбирает честные метрики.',terminal:true,skills:['budget']},
    {id:'close',title:'Контракт не продлили',body:'Клиент ушёл к конкуренту.',terminal:true},
  ],
});
const create = (source = graph()) => initialPublishedWorld({revisionId,slug:'demo-campaign',title:'Учебный бриф',revision:1,graph:source});
const play = (state, optionId) => advancePublishedWorld(state,{optionId});

test('accepts the same existing publication schema and opens the visible entry episode', () => {
  assert.deepEqual(validateContentGraph(graph()),[]);
  const state=create();
  assert.equal(state.trackId,'authored');
  assert.equal(state.revisionId,revisionId);
  assert.equal(state.revision,1);
  assert.equal(state.period,0);
  assert.equal(state.chapter,1);
  assert.equal(state.status,'active');
  assert.equal(state.currentNode,'brief');
  assert.equal(state.episode.lesson,'Клиенту нужно больше заявок.');
  assert.deepEqual(state.episode.choices.map(({id})=>id),['expensive','research']);
  assert.equal(state.metrics.xp,0);
});

test('choices alter the visited episode, skill evidence, and which terminal branch is reached', () => {
  const close=play(play(create(),'expensive'),'close');
  const success=play(play(create(),'research'),'success');
  assert.equal(close.status,'complete');
  assert.equal(success.status,'complete');
  assert.equal(success.ending,'success');
  assert.equal(close.ending,'close');
  assert.equal(success.episode.terminal,true);
  assert.ok(success.episode.lesson.includes('метрики'));
  assert.ok(close.episode.lesson.includes('конкуренту'));
  assert.deepEqual(success.skillEvidence.map(e=>e.id),['audience','budget']);
  assert.equal(close.metrics.learnedSkills,0);
  assert.deepEqual(close.episode.choices,[]);
});

test('prerequisite confirmation and recovery loops do not farm experience', () => {
  const expensive=play(create(),'expensive');
  assert.deepEqual(expensive.skillEvidence,[]);
  assert.equal(expensive.pendingSkills[0].id,'budget');
  const recovery=play(expensive,'brief');
  assert.equal(recovery.report.outcome,'recovery');
  assert.equal(recovery.metrics.xp,expensive.metrics.xp);
  const research=play(recovery,'research');
  assert.deepEqual(research.report.newSkills.map(e=>e.id),['audience','budget']);
  assert.equal(research.skillEvidence.find(e=>e.id==='budget').observedAt,1);
  assert.equal(research.skillEvidence.find(e=>e.id==='budget').period,3);
  assert.equal(play(research,'expensive').metrics.xp,research.metrics.xp);
});

test('history remains bounded and recovery never makes the valid terminal branch unavailable', () => {
  let world = create();
  for (let i=0;i<60;i++) world=play(play(world,'expensive'),'brief');
  assert.equal(world.period,120);
  assert.equal(world.metrics.visitedNodes,2);
  assert.equal(world.metrics.xp,20);
  assert.equal(world.history.length,PUBLISHED_HISTORY_LIMIT);
  assert.equal(world.history[0].period,120);
  assert.equal(world.history.at(-1).period,120-PUBLISHED_HISTORY_LIMIT+1);
  assert.equal(play(play(world,'research'),'success').status,'complete');
});

test('version snapshots are independent of later edits and public responses hide future content', () => {
  const source=graph();
  const original=create(source);
  const before=JSON.stringify(original);
  source.nodes.find(n=>n.id==='research').body='Изменённая версия занятия.';
  const second=initialPublishedWorld({revisionId:newRevisionId,slug:'demo-campaign',title:'Новый бриф',revision:2,graph:source});
  assert.equal(JSON.stringify(original),before);
  assert.notEqual(original.graphHash,second.graphHash);
  assert.throws(()=>{original.graphSnapshot.nodes[0].next.push('success');},TypeError);
  const originalTurn=play(original,'research');
  const secondTurn=play(second,'research');
  assert.notEqual(originalTurn.episode.lesson,secondTurn.episode.lesson);
  assert.equal(originalTurn.revisionId,revisionId);
  assert.equal(secondTurn.revisionId,newRevisionId);
  const player=publicPublishedWorld(original);
  assert.equal(player.currentNode,'brief');
  for (const key of ['graphSnapshot','graphHash','pendingSkills','visited']) assert.ok(!Object.hasOwn(player,key));
  assert.ok(!JSON.stringify(player).includes('Дорогие показы'));
});

test('database persistence keeps pin and digest, not a copied graph; hash ignores JSON object key order', () => {
  const original=play(create(),'expensive');
  const saved=JSON.parse(JSON.stringify(persistPublishedWorld(original)));
  const reverseFields=o=>Object.fromEntries(Object.entries(o).reverse());
  const fromDb=reverseFields(graph());
  fromDb.nodes=fromDb.nodes.map(reverseFields);
  assert.ok(!Object.hasOwn(saved,'graphSnapshot'));
  assert.equal(saved.graphHash,original.graphHash);
  const rehydrated=rehydratePublishedWorld(saved,fromDb);
  assert.deepEqual(play(rehydrated,'research'),play(original,'research'));
  fromDb.nodes[0].title='Правка';
  assert.throws(()=>rehydratePublishedWorld(saved,fromDb),/изменился/);
  assert.throws(()=>play(saved,'research'),/не совпадает/);
});

test('rejects unknown node, extra input, terminal turns, dead ends, and impossible prerequisites', () => {
  const state=create();
  assert.throws(()=>play(state,'success'),/переход недоступен/);
  assert.throws(()=>advancePublishedWorld(state,{optionId:'expensive',period:10}),/Выберите/);
  assert.throws(()=>play(play(play(state,'research'),'success'),'brief'),/Ход недоступен/);
  const noExit=graph();
  noExit.nodes[1].next=['expensive'];
  assert.throws(()=>create(noExit),/финал/);
  const badSkill=graph();
  badSkill.skills[1].requires=['budget'];
  assert.throws(()=>create(badSkill),/Циклическая/);
  const unsupported=graph();
  unsupported.nodes[0].action='not-content';
  assert.throws(()=>create(unsupported),/Некорректный узел/);
  const one=initialPublishedWorld({revisionId,slug:'tiny',title:'Финал',revision:1,graph:{entry:'end',nodes:[
    {id:'end',title:'Финал',body:'Стартовый финал.',terminal:true}],skills:[]}});
  assert.equal(one.status,'complete');
  assert.equal(one.episode.lesson,'Стартовый финал.');
});

test('authored numeric consequences apply on initial entry and the first visit only, capped to actual resources', () => {
  const withEffects=graph();
  withEffects.nodes[0].effects={budget:-8000,trust:12};
  withEffects.nodes[1].effects={budget:-50000,trust:-100,reputation:-17};
  withEffects.nodes[2].effects={budget:7600,trust:90,reputation:100};
  assert.deepEqual(validateContentGraph(withEffects),[]);
  let world=create(withEffects);
  assert.deepEqual(world.initialResourceEffects,{budget:-8000,trust:12});
  assert.equal(world.metrics.budget,42000);
  assert.equal(world.metrics.trust,82);
  world=play(world,'expensive');
  assert.deepEqual(world.report.resourceEffects,{budget:-42000,trust:-82,reputation:-17});
  assert.equal(world.metrics.budget,0);
  assert.equal(world.metrics.trust,0);
  assert.match(world.report.feedback,/Бюджет:.*₽/);
  world=play(play(world,'brief'),'expensive');
  assert.deepEqual(world.report.resourceEffects,{});
  assert.equal(world.metrics.reputation,23);
  world=play(world,'research');
  assert.deepEqual(world.report.resourceEffects,{budget:7600,trust:90,reputation:77});
  assert.equal(world.metrics.reputation,100);
  assert.deepEqual(world.report.metrics,world.metrics);
  const player=publicPublishedWorld(world);
  assert.equal(player.metrics.budget,7600);
  assert.ok(!JSON.stringify(player).includes('"effects"'));
});

test('both admin and engine reject non-integer, unknown and out-of-range effects; changing effects changes the pin', () => {
  for (const effects of [null,[],{cash:1},{budget:50001},{trust:-101},{reputation:2.5},{budget:'+5000'},{trust:{delta:1}},{budget:Infinity}]) {
    const source=graph();
    source.nodes[0].effects=effects;
    assert.ok(validateContentGraph(source).some(issue=>/Эффекты/.test(issue)),JSON.stringify(effects));
    assert.throws(()=>create(source),/Эффекты/);
  }
  const withEffects=graph();
  withEffects.nodes[1].effects={reputation:15,budget:100};
  const campaign=create(withEffects);
  assert.notEqual(campaign.graphHash,create().graphHash);
  const saved=persistPublishedWorld(campaign);
  withEffects.nodes[1].effects={budget:100,reputation:15};
  assert.deepEqual(rehydratePublishedWorld(saved,withEffects),campaign);
  withEffects.nodes[1].effects.reputation=16;
  assert.throws(()=>rehydratePublishedWorld(saved,withEffects),/изменился/);
  const legacy=persistPublishedWorld(create());
  for (const name of ['budget','trust','reputation']) delete legacy.metrics[name];
  assert.equal(publicPublishedWorld(legacy).metrics.budget,50000);
  assert.equal(play(rehydratePublishedWorld(legacy,graph()),'research').metrics.trust,70);
});

test('authored NPC dialogue metadata and inventory project only current data and apply actual changes once', () => {
  const authored=graph();
  authored.npcs=[{id:'owner',name:'Рита',role:'Владелица кофейни'},{id:'auditor',name:'Федя'}];
  authored.items=[{id:'sample',title:'Пробные купоны',initial:9995},
    {id:'constructor',title:'Партии кофе',initial:3},{id:'unlisted',title:'Карты',initial:0}];
  Object.assign(authored.nodes[0],{npcId:'owner',chapterLabel:'Часть I. Знакомство',brief:'Предложите способ проверить спрос.',
    itemEffects:{sample:1000,constructor:-3}});
  Object.assign(authored.nodes[1],{npcId:'auditor',chapterLabel:'Часть II. Проверка',brief:'Аудитор приготовил материалы.',
    itemEffects:{constructor:12,sample:-20}});
  authored.nodes[2].itemEffects={constructor:-999,sample:0};
  const source=create(authored);
  const publicSource=publicPublishedWorld(source);
  assert.equal(publicSource.episode.npc,'Рита');
  assert.equal(publicSource.episode.npcRole,'Владелица кофейни');
  assert.equal(publicSource.episode.chapterLabel,'Часть I. Знакомство');
  assert.equal(publicSource.episode.brief,'Предложите способ проверить спрос.');
  assert.deepEqual(publicSource.inventory,[
    {id:'sample',title:'Пробные купоны',count:10000}, {id:'constructor',title:'Партии кофе',count:0},
    {id:'unlisted',title:'Карты',count:0},
  ]);
  assert.deepEqual(publicSource.initialInventoryChanges,[
    {id:'sample',title:'Пробные купоны',delta:5,count:10000}, {id:'constructor',title:'Партии кофе',delta:-3,count:0},
  ]);
  for(const secret of ['itemEffects','npcs','graphHash','Федя','Аудитор приготовил']) {
    assert.ok(!JSON.stringify(publicSource).includes(secret),secret);
  }
  const second=play(source,'expensive');
  assert.equal(second.episode.npc,'Федя');
  assert.equal(second.episode.npcRole,null);
  assert.match(second.report.feedback,/Партии кофе/);
  assert.deepEqual(second.report.inventoryChanges,[
    {id:'sample',title:'Пробные купоны',delta:-20,count:9980},{id:'constructor',title:'Партии кофе',delta:12,count:12},
  ]);
  const repeat=play(play(second,'brief'),'expensive');
  assert.deepEqual(repeat.inventory,second.inventory);
  assert.deepEqual(repeat.report.inventoryChanges,[]);
  const finished=play(repeat,'research');
  assert.equal(finished.episode.npc,'Наставник');
  assert.deepEqual(finished.report.inventoryChanges,[{id:'constructor',title:'Партии кофе',delta:-12,count:0}]);
  assert.equal(play(finished,'success').status,'complete');
});

test('extras participate in graph pins, reordering object keys is harmless, and progress cannot get duplicate stock', () => {
  const authored=graph();
  authored.npcs=[{id:'one',name:'Настя',role:'Наставница'}];
  authored.items=[{id:'delta',title:'Жетоны',initial:40},{id:'note',title:'Карточки',initial:2}];
  Object.assign(authored.nodes[0],{npcId:'one',itemEffects:{note:2,delta:1}});
  assert.notEqual(create(authored).graphHash,create().graphHash);
  const saved=JSON.parse(JSON.stringify(persistPublishedWorld(create(authored))));
  authored.nodes[0].itemEffects={delta:1,note:2};
  authored.npcs[0]={role:'Наставница',id:'one',name:'Настя'};
  assert.deepEqual(rehydratePublishedWorld(saved,authored).inventory,saved.inventory);
  assert.throws(()=>rehydratePublishedWorld({...saved,inventory:[saved.inventory[0],saved.inventory[0]]},authored),/инвентарь/);
  assert.throws(()=>rehydratePublishedWorld({...saved,inventory:undefined},authored),/инвентарь/);
  authored.npcs[0].role='Сотрудница';
  assert.throws(()=>rehydratePublishedWorld(saved,authored),/изменился/);
  const old=JSON.parse(JSON.stringify(persistPublishedWorld(create())));
  delete old.inventory;
  delete old.episode.npcRole;
  delete old.episode.chapterLabel;
  assert.equal(publicPublishedWorld(old).episode.chapterLabel,null);
  assert.deepEqual(rehydratePublishedWorld(old,graph()).inventory,[]);
});

test('playable graph rejects unbounded declarations, duplicates, unknown references and executable expressions', () => {
  for(const alter of [
    g=>g.npcs=null,
    g=>g.npcs=[{id:'npc',name:'Имя',role:' '}],
    g=>g.npcs=[{id:'npc',name:'Имя',role:'Роль'},{id:'npc',name:'Другое имя'}],
    g=>g.nodes[0].npcId='ghost',
    g=>g.nodes[0].brief='x'.repeat(1201),
    g=>g.nodes[0].chapterLabel='x'.repeat(121),
    g=>g.items=[{id:'one',title:'Жетон',initial:10001}],
    g=>g.items=[{id:'one',title:'Жетон',initial:1},{id:'one',title:'Другой жетон',initial:0}],
    g=>g.nodes[0].itemEffects={ghost:1},
    g=>{g.items=[{id:'one',title:'Жетон',initial:0}];g.nodes[0].itemEffects={one:1001}},
    g=>{g.items=[{id:'one',title:'Жетон',initial:0}];g.nodes[0].itemEffects={one:'20+3'}},
    g=>{g.items=[{id:'one',title:'Жетон',initial:0}];g.nodes[0].itemEffects={one:{delta:12}}},
  ]){
    const changed=graph();alter(changed);
    assert.throws(()=>create(changed),RangeError);
  }
});

test('editor and engine agree on Unicode accepted by PostgreSQL JSONB',()=>{
  const ready=graph();
  ready.nodes[0].brief='Привет!\nРабочая ситуация ☕🙂';
  ready.npcs=[{id:'owner',name:'Мира',role:'Владелица'}];
  ready.nodes[0].npcId='owner';
  assert.deepEqual(validateContentGraph(ready),[]);
  assert.equal(create(ready).episode.brief,ready.nodes[0].brief);
  for(const [type,field] of [['nodes','brief'],['nodes','body'],['nodes','chapterLabel'],['npcs','name']]){
    for(const bad of ['Не проходит\0','Не проходит\ud800']){
      const broken=structuredClone(ready);
      broken[type][0][field]=bad;
      assert.ok(validateContentGraph(broken).length>0);
      assert.throws(()=>create(broken),RangeError);
    }
  }
});
