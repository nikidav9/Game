import {advanceWorld,initialWorld,MARKETING_VERSION} from '../packages/world-engine/marketing.mjs';
export {chapters as offlineCafeChapters} from './marketing.mjs';

/** A short public campaign; only canonical scenario IDs are saved in the guest browser. */
export const offlineCafeMaxWeeks=12;

const choice=(id,title,decision)=>Object.freeze({id,title,decision:Object.freeze(decision)});
export const offlineCafeChoices=Object.freeze([
  choice('neighbor-quality','Качественный кофе для соседей местного квартала',{
    audience:'neighbors',channel:'local',offer:'quality',budget:3500,retention:'loyalty',strategy:'balanced',
  }),
  choice('office-breakfast','Быстрый завтрак сотрудникам офисов через поиск',{
    audience:'office',channel:'search',offer:'combo',budget:4200,retention:'none',strategy:'profit',
  }),
  choice('student-combo','Доступное комбо студентам в соцсетях',{
    audience:'students',channel:'social',offer:'combo',budget:3100,retention:'none',strategy:'balanced',
  }),
  choice('wide-discount','Широкая акция со скидкой в соцсетях',{
    audience:'office',channel:'social',offer:'discount',budget:10000,retention:'none',strategy:'growth',
  }),
  choice('regular-guest','Персональные предложения постоянным гостям',{
    audience:'neighbors',channel:'local',offer:'quality',budget:2400,retention:'personal',strategy:'profit',
  }),
  choice('test-local-offers','Сравнить два предложения для соседей A/B-тестом',{
    audience:'neighbors',channel:'local',offer:'quality',budget:4000,retention:'loyalty',strategy:'experiment',
  }),
  choice('maps-search','Вложиться в видимость кофейни на картах с отложенным эффектом',{
    audience:'office',channel:'seo',offer:'combo',budget:2700,retention:'loyalty',strategy:'profit',
  }),
  choice('restore-cafe','Снизить расходы и вернуть постоянных гостей',{
    audience:'neighbors',channel:'local',offer:'quality',budget:1800,retention:'loyalty',strategy:'recover',
  }),
]);
const scenarios=new Map(offlineCafeChoices.map(entry=>[entry.id,entry]));

export function offlineCafeDecision(world,choiceId){
  if(typeof choiceId!=='string'||!scenarios.has(choiceId))throw new RangeError('Это решение не входит в офлайн-практику.');
  if(!world||world.engineVersion!==MARKETING_VERSION||world.status!=='active'||
     !Number.isSafeInteger(world.week)||world.week<0||world.week>=offlineCafeMaxWeeks||
     !Number.isSafeInteger(world.adLimit)||world.adLimit<0) {
    throw new RangeError('Новый ход недоступен. Начни другую учебную кампанию.');
  }
  const {decision}=scenarios.get(choiceId);
  return {...decision,budget:Math.min(decision.budget,world.adLimit)};
}

/** Replay from trusted fixtures, never importing a world state or free-form decision from storage. */
export function replayOfflineCafe(choiceIds){
  if(!Array.isArray(choiceIds))throw new TypeError('История должна быть списком решений.');
  if(choiceIds.length>offlineCafeMaxWeeks||Object.keys(choiceIds).length!==choiceIds.length) {
    throw new RangeError('Некорректная длина истории офлайн-практики.');
  }
  let world=initialWorld();
  for(let i=0;i<choiceIds.length;i++){
    if(!Object.hasOwn(choiceIds,i))throw new RangeError('В истории отсутствует решение.');
    world=advanceWorld(world,offlineCafeDecision(world,choiceIds[i]));
  }
  return world;
}
