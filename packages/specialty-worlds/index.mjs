import {specialtyWorlds} from '../../content/specialty-worlds.mjs';
import {businessModels} from '../../content/specialty-business.mjs';
import {opsModels} from './ops-models.mjs';

export {specialtyWorlds};
export const SPECIALTY_WORLD_ENGINE_VERSION=1;
const models=Object.freeze({...businessModels,...opsModels});
const has=(record,key)=>typeof key==='string'&&Object.hasOwn(record,key);
const reject=(message)=>new RangeError(message);
const numericMetrics=(metrics)=>metrics&&typeof metrics==='object'&&!Array.isArray(metrics)&&
  Object.values(metrics).every(value=>value===null||typeof value==='boolean'||typeof value==='string'||Number.isFinite(value));

export function createSpecialtyWorld(trackId){
  if(!has(specialtyWorlds,trackId)||!has(models,trackId))throw reject('Профессиональная кампания не найдена.');
  const {metrics,params={}}=structuredClone(models[trackId].initial);
  return {engineVersion:SPECIALTY_WORLD_ENGINE_VERSION,trackId,period:0,chapter:1,status:'active',metrics,params,
    history:[],report:null,crisis:false,ending:null};
}

export function advanceSpecialtyWorld(state,decision){
  if(!state||state.engineVersion!==SPECIALTY_WORLD_ENGINE_VERSION||!has(specialtyWorlds,state.trackId)||
    !Number.isSafeInteger(state.chapter)||state.period!==state.chapter-1||state.status!=='active') {
    throw reject('Невозможно совершить ход.');
  }
  const {trackId,chapter}=state;
  const track=specialtyWorlds[trackId];
  const unit=track.chapters[chapter-1];
  if(!unit||typeof decision?.optionId!=='string')throw reject('Выбери решение в текущей главе.');
  const selected=unit.choices.find(({id})=>id===decision.optionId);
  if(!selected)throw reject('Это решение недоступно в текущей главе.');
  const period=state.period+1;
  const prior={...state,metrics:structuredClone(state.metrics),params:structuredClone(state.params)};
  const {metrics,params=prior.params,risk,goal,feedback:observation}=models[trackId].step(prior,{period,chapter,optionId:selected.id});
  if(!numericMetrics(metrics)||typeof observation!=='string'||typeof goal!=='boolean'||
    (typeof risk!=='boolean'&&!Number.isFinite(risk))) throw new Error('Внутренняя ошибка учебной модели.');
  const last=chapter===track.chapters.length;
  const crisis=typeof risk==='number'?risk>=60:risk;
  const outcome=last?(goal?'success':'struggling'):crisis?'crisis':state.crisis?'recovery':'developing';
  const suffix=last?(goal?' Цель кампании достигнута.':' Цель не достигнута: в новом прохождении попробуй изменить стратегию до финальной главы.'):
    crisis?' Работа в зоне риска, но обучение продолжается: на следующем шаге можно скорректировать решение.':
    state.crisis?' Критические показатели улучшились, работа вернулась из зоны риска.':'';
  const report={period,chapter:unit.id,choice:selected.id,feedback:`${selected.explanation} ${observation}${suffix}`,outcome,metrics};
  return {...state,period,chapter:last?chapter:chapter+1,status:last?'complete':'active',metrics,params,
    history:[report,...state.history],report,crisis,ending:last?outcome:null};
}
