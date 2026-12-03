import {practiceTasks,skillGraph} from '../../content/practice-bank.mjs';
import {applyEvidence,evaluatePractice} from './index.mjs';

const probes=Object.freeze({
  marketing:{
    title:'Маркетинг',
    taskIds:['segment-need','chart-retrace','cpa-number','simulate-week','ab-one-thing'],
  },
  python:{
    title:'Python-разработка',
    taskIds:['fix-decimal','invalid-order-flow','diagnose-repeated','release-tree'],
  },
  javascript:{
    title:'Веб-разработка на JavaScript',
    taskIds:['read-mobile','string-quantity','funnel-order','debug-stock-case','form-edge'],
  },
  sql:{
    title:'Аналитика SQL',
    taskIds:['read-paid','sql-null-value','table-loss','arrange-joins','outlier-resolution'],
  },
});

export const diagnosticTracks=Object.freeze(Object.keys(probes));
const minimumAnswers=2;
const recommendationLimit=5;
const taskMap=new Map(practiceTasks.map(task=>[task.id,task]));
const skillMap=new Map(skillGraph.map(skill=>[skill.id,skill]));
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===null||Object.getPrototypeOf(x)===Object.prototype);
const own=(x,key)=>Object.hasOwn(x,key);
const readyThreshold=80;
const gapThreshold=75;
const masteryThreshold=70;
const difficultyTitle={1:'С основ',2:'С применением',3:'Со сложных задач'};
const reasonLabels={
  'weak-foundation':'Сначала закрепить основу',
  'practice-gap':'Потренировать то, где возникла ошибка',
  'spaced-review':'Повторить: плановый срок уже пришёл',
  'skill-baseline':'Проверить ещё не оценённый базовый навык',
  'new-application':'Применить навык в новой задаче',
  'consolidate':'Закрепить изученное',
};
const publicTaskFields=['id','kind','answerType','track','skillId','title','difficulty','prompt','options','fields',
  'rows','columns','series','unit','total'];

function forTrack(track) {
  if(typeof track!=='string'||!own(probes,track)) throw new RangeError('Для этого направления пока нет отдельной диагностики.');
  return probes[track];
}

function safeTask(task) {
  if(!task||task.answerType==='none') throw new Error('В диагностическом наборе не хватает проверяемого задания.');
  return structuredClone(Object.fromEntries(publicTaskFields.filter(key=>own(task,key)).map(key=>[key,task[key]])));
}

/** A read-only authored probe. Lessons, hints and solution materials are not returned. */
export function getDiagnostic(track) {
  const {title,taskIds}=forTrack(track);
  return {track,title,optional:true,tasks:taskIds.map(taskId=>safeTask(taskMap.get(taskId))),minAnswers:minimumAnswers};
}

function reviewDate(value) {
  if(typeof value!=='string'||value.length>60)return null;
  const time=Date.parse(value);
  return Number.isFinite(time)?new Date(time).toISOString():null;
}

function safeProgress(provider,at) {
  if(provider===undefined||provider===null)return new Map();
  if(!plain(provider))throw new TypeError('Неверные данные добровольного повторения.');
  const result=new Map();
  for(const [id,value] of Object.entries(provider)){
    if(!skillMap.has(id)||!plain(value)||!Number.isFinite(value.mastery)||value.mastery<0||value.mastery>100)continue;
    const practiced=reviewDate(value.lastPracticedAt);
    if(practiced&&practiced>at)continue;
    const nextReviewAt=reviewDate(value.nextReviewAt);
    result.set(id,{
      mastery:value.mastery,
      attempts:Number.isSafeInteger(value.attempts)&&value.attempts>=0?Math.min(value.attempts,1_000_000):0,
      streak:Number.isSafeInteger(value.streak)&&value.streak>=0?Math.min(value.streak,1000):0,
      lastEvidenceId:typeof value.lastEvidenceId==='string'&&value.lastEvidenceId.length<=80?value.lastEvidenceId:null,
      lastPracticedAt:practiced,
      nextReviewAt,
    });
  }
  return result;
}

function sample(track,answers,taskIds,at,prior) {
  if(!Array.isArray(answers)||answers.length<minimumAnswers||answers.length>taskIds.length) {
    throw new RangeError('Ответь хотя бы на два задания. Остальные можно пропустить.');
  }
  const taskOrder=new Map(taskIds.map((id,index)=>[id,index]));
  const submitted=new Set();
  const results=[];
  for(const item of answers){
    if(!plain(item)||Object.keys(item).length!==2||!own(item,'taskId')||!own(item,'answer')||
       typeof item.taskId!=='string'||!taskOrder.has(item.taskId)||submitted.has(item.taskId)) {
      throw new RangeError('Каждое задание из этого набора можно отправить только один раз.');
    }
    const result=evaluatePractice(item.taskId,item.answer);
    if(!result.valid) throw new RangeError('Ответ на «'+taskMap.get(item.taskId).title+'» не соответствует формату.');
    submitted.add(item.taskId);
    results.push(result);
  }
  results.sort((a,b)=>taskOrder.get(a.taskId)-taskOrder.get(b.taskId));
  const evidence=new Map();
  for(const result of results){
    const row=evidence.get(result.skillId)??{scores:[],spacing:prior.get(result.skillId)};
    row.scores.push(result.score);
    row.spacing=applyEvidence(row.spacing,result,at);
    evidence.set(result.skillId,row);
  }
  for(const record of evidence.values())record.score=Math.round(record.scores.reduce((a,b)=>a+b,0)/record.scores.length);
  const scope=skillGraph.filter(skill=>skill.tracks.includes(track));
  const summary=scope.map(skill=>{
    const row=evidence.get(skill.id);
    return {skillId:skill.id,title:skill.title,observed:Boolean(row),score:row?.score??null,evidence:row?.scores.length??0};
  });
  return {results,submitted,evidence,summary};
}

function recommendationCandidates({track,at,prior,evidence,submitted,level}) {
  const confirmed=new Map();
  function provisionallyReady(skillId) {
    if(confirmed.has(skillId))return confirmed.get(skillId);
    const skill=skillMap.get(skillId);
    if(!skill)return false;
    confirmed.set(skillId,false);
    const score=evidence.get(skillId)?.score;
    const shown=score===undefined?(prior.get(skillId)?.mastery??0)>=masteryThreshold:score>=readyThreshold;
    const ready=shown&&skill.prerequisites.every(provisionallyReady);
    confirmed.set(skillId,ready);
    return ready;
  }

  return practiceTasks.filter(task=>task.track===track).flatMap(task=>{
    const skill=skillMap.get(task.skillId);
    if(!skill||!skill.prerequisites.every(provisionallyReady))return [];
    const historical=prior.get(task.skillId);
    const observed=evidence.get(task.skillId);
    const score=observed?.score;
    const weakness=score!==undefined&&score<gapThreshold;
    const seen=submitted.has(task.id);
    const due=historical?.nextReviewAt!=null&&historical.nextReviewAt<=at;
    const isLab=task.answerType==='none';
    const skillKnown=provisionallyReady(skill.id);
    const goalDifficulty=level===1?2:level===2?3:4;
    let reason;
    if(weakness&&!isLab)reason=skill.prerequisites.length?'practice-gap':'weak-foundation';
    else if(due&&!isLab)reason='spaced-review';
    else if(!seen && !skillKnown && !skill.prerequisites.length && !isLab)reason='skill-baseline';
    else if(!seen && !weakness && (skillKnown||skill.prerequisites.length>0))reason='new-application';
    else if(!isLab)reason='consolidate';
    if(!reason)return [];
    return [{
      taskId:task.id,title:task.title,track,skillId:skill.id,difficulty:task.difficulty,
      reason,reasonLabel:reasonLabels[reason],reviewDue:due,
      nextReviewAt:due?historical.nextReviewAt:observed?.spacing?.nextReviewAt??historical?.nextReviewAt??null,
      ...(isLab&&task.activity?{activity:{trackId:task.activity.trackId,chapterId:task.activity.chapterId}}:{}),
      // Prefer a new probe for a weak skill and then difficulty near the suggested level.
      order:(seen?20:0)+Math.abs(goalDifficulty-task.difficulty),
    }];
  }).sort((a,b)=>a.order-b.order||a.difficulty-b.difficulty||a.taskId.localeCompare(b.taskId,'en'));
}

function selectRecommendations(candidates) {
  const result=[],usedSkills=new Set();
  const group=(key)=>{
    if(key==='weak-foundation'||key==='practice-gap')return 'weak';
    if(key==='spaced-review')return 'due';
    if(key==='skill-baseline')return 'baseline';
    if(key==='new-application')return 'application';
    return 'consolidate';
  };
  function add(candidate) {
    if(result.length>=recommendationLimit||usedSkills.has(candidate.skillId))return;
    const {order:_,...publicItem}=candidate;
    usedSkills.add(candidate.skillId);
    result.push(publicItem);
  }
  // Start with the biggest relevant gap, reserve a slot for overdue work when
  // present, then offer real transfer rather than an exhaustive re-test.
  for(const kind of ['weak','due','baseline','application']){
    const candidate=candidates.find(item=>group(item.reason)===kind&&!usedSkills.has(item.skillId));
    if(candidate)add(candidate);
  }
  for(const kind of ['weak','due','baseline','application','consolidate']){
    for(const candidate of candidates)if(group(candidate.reason)===kind)add(candidate);
  }
  // If a track has very few different skills, at most one different task on a
  // previously mentioned skill can be offered as a fresh application.
  if(result.length<recommendationLimit&&!result.some(item=>item.reason==='new-application')){
    const candidate=candidates.find(item=>item.reason==='new-application'&&!result.some(chosen=>chosen.taskId===item.taskId));
    if(candidate){
      const {order:_,...publicItem}=candidate;
      result.push(publicItem);
    }
  }
  return result;
}

/** Grade evidence for an optional recommendation, without persisting it or granting rank. */
export function evaluateDiagnostic(track,answers,providedNow=new Date(),progressBySkill) {
  const {taskIds}=forTrack(track);
  const parsed=providedNow instanceof Date?providedNow.getTime():
    typeof providedNow==='string'?Date.parse(providedNow):NaN;
  if(!Number.isFinite(parsed))throw new TypeError('Нужна корректная дата оценки.');
  const evaluatedAt=new Date(parsed).toISOString();
  const prior=safeProgress(progressBySkill,evaluatedAt);
  const {results,submitted,evidence,summary}=sample(track,answers,taskIds,evaluatedAt,prior);
  const score=Math.round(results.reduce((sum,result)=>sum+result.score,0)/results.length);
  const entrySkills=taskIds.map(id=>taskMap.get(id).skillId).filter(id=>!skillMap.get(id).prerequisites.length);
  const weakBase=entrySkills.some(id=>evidence.has(id)&&evidence.get(id).score<gapThreshold);
  const checkedBase=entrySkills.every(id=>(evidence.get(id)?.score??0)>=readyThreshold);
  const level=weakBase||score<55?1:score>=85&&checkedBase&&results.length>=taskIds.length-1?3:2;
  const recommendations=selectRecommendations(recommendationCandidates({track,at:evaluatedAt,prior,evidence,submitted,level}));
  return {track,answered:results.length,total:taskIds.length,score,difficulty:{level,label:difficultyTitle[level]},
    results:results.map(({taskId,skillId,score,passed})=>({taskId,skillId,score,passed})),
    recommendations,skills:summary,evaluatedAt};
}
