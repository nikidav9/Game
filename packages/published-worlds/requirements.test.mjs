import test from 'node:test';
import assert from 'node:assert/strict';
import {initialPublishedWorld,advancePublishedWorld,publicPublishedWorld,persistPublishedWorld,rehydratePublishedWorld} from './index.mjs';
import {validateContentGraph} from '../../apps/api/src/admin.mjs';

const revisionId='2da4e534-887b-4ce8-be1a-ef841ce6d157';
const make=graph=>initialPublishedWorld({revisionId,slug:'legacy-pinned',title:'Прежний',revision:1,graph});
function graphFor() {
  return {
    entry:'start',skills:[],items:[{id:'constructor',title:'Ключ',initial:0}],
    nodes:[
      {id:'start',title:'Вход',next:['workshop','bonus','constructor'],requirements:{bonus:{itemId:'constructor',min:2}}},
      {id:'workshop',title:'Мастерская',next:['start'],itemEffects:{constructor:2}},
      {id:'bonus',title:'Особый финал',terminal:true,body:'Будущая сцена'},
      {id:'constructor',title:'Открытый финал',terminal:true},
    ],
  };
}

test('current choice shows an inventory lock, rejects a direct advance and unlocks after earned stock',()=>{
  const graph=graphFor();
  assert.deepEqual(validateContentGraph(graph),[]);
  let state=make(graph);
  assert.ok(Object.isFrozen(state.graphSnapshot.nodes[0].requirements.bonus));
  const before=publicPublishedWorld(state);
  assert.deepEqual(before.episode.choices.find(c=>c.id==='bonus'),{
    id:'bonus',label:'Особый финал',explanation:null,locked:true,
    requirement:{itemId:'constructor',title:'Ключ',min:2,count:0},
    requirementText:'«Ключ»: нужно 2, сейчас 0.',
  });
  assert.deepEqual(before.episode.choices.find(c=>c.id==='constructor'),{
    id:'constructor',label:'Открытый финал',explanation:null,
  });
  assert.doesNotMatch(JSON.stringify(before),/graphSnapshot|graphHash|"requirements"|Будущая сцена/);
  assert.throws(()=>advancePublishedWorld(state,{optionId:'bonus'}),/переход закрыт/);
  assert.equal(advancePublishedWorld(state,{optionId:'constructor'}).status,'complete');
  state=advancePublishedWorld(state,{optionId:'workshop'});
  assert.equal(state.inventory[0].count,2);
  assert.ok(state.episode.choices.every(choice=>!Object.hasOwn(choice,'requirement')));
  state=advancePublishedWorld(state,{optionId:'start'});
  const restored=rehydratePublishedWorld(JSON.parse(JSON.stringify(persistPublishedWorld(state))),graph);
  const unlocked=publicPublishedWorld(restored).episode.choices.find(c=>c.id==='bonus');
  assert.equal(unlocked.locked,false);
  assert.equal(unlocked.requirement.count,2);
  const ending=advancePublishedWorld(restored,{optionId:'bonus'});
  assert.equal(ending.status,'complete');
  assert.equal(ending.inventory[0].count,2,'a transition checks stock but does not spend it');
  assert.deepEqual(ending.report.inventoryChanges,[]);
});

test('editor and engine reject invalid or conservatively impossible gates and gated-only endings',()=>{
  const cases=[
    [/объектом с идентификаторами/,g=>{g.nodes[0].requirements=[];}],
    [/несуществующий исходящий переход/,g=>{g.nodes[0].requirements.missing={itemId:'constructor',min:1};}],
    [/объявленный предмет/,g=>{g.nodes[0].requirements.bonus.itemId='missing';}],
    [/объявленный предмет/,g=>{g.nodes[0].requirements.bonus.operator='>'; }],
    [/целым числом/,g=>{g.nodes[0].requirements.bonus.min=0;}],
    [/целым числом/,g=>{g.nodes[0].requirements.bonus.min=1.5;}],
    [/целым числом/,g=>{g.nodes[0].requirements.bonus.min='2';}],
    [/целым числом/,g=>{g.nodes[0].requirements.bonus.min=10001;}],
    [/путь до финала без условий/,g=>{g.nodes[0].requirements.constructor={itemId:'constructor',min:1};}],
    [/нельзя собрать/,g=>{g.nodes[0].requirements.bonus.min=3;}],
    // The rewards in the two terminal rooms cannot fund entering the first one.
    [/до первого прохода/,g=>{
      delete g.nodes[1].itemEffects;g.nodes[2].itemEffects={constructor:4};g.nodes[3].itemEffects={constructor:4};
    }],
    [/до первого прохода/,g=>{
      g.items[0].initial=2;g.nodes[0].itemEffects={constructor:-2};delete g.nodes[1].itemEffects;
    }],
  ];
  for(const [pattern,edit] of cases){
    const graph=graphFor();edit(graph);
    assert.match(validateContentGraph(graph).join(' '),pattern);
    assert.throws(()=>make(graph),pattern);
  }
  const ceiling=graphFor();
  ceiling.items[0].initial=9999;
  ceiling.nodes[0].requirements.bonus.min=10000;
  assert.deepEqual(validateContentGraph(ceiling),[]);
  assert.equal(make(ceiling).episode.choices[1].locked,true);
});

test('legacy pins with no requirements retain their canonical digest and resume',()=>{
  const legacy={entry:'start',nodes:[
    {id:'start',title:'Вход',next:['end']},{id:'end',title:'Финал',terminal:true}
  ],skills:[]};
  const state=make(legacy);
  const previousReleaseHash='e8bd2a14f8fe6418921ad4312497faf4ea23e8fb027b64bd7d5f6da18916900e';
  assert.equal(state.graphHash,previousReleaseHash);
  assert.ok(state.graphSnapshot.nodes.every(node=>!Object.hasOwn(node,'requirements')));
  const saved=JSON.parse(JSON.stringify(persistPublishedWorld(state)));
  saved.graphHash=previousReleaseHash;
  assert.equal(advancePublishedWorld(rehydratePublishedWorld(saved,legacy),{optionId:'end'}).status,'complete');
});
