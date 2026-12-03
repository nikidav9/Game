import { practiceTasks, skillGraph } from '../../content/practice-bank.mjs';
import { solutions } from './solutions.mjs';

const tasksById = new Map(practiceTasks.map(t=>[t.id,t]));
const skillById = new Map(skillGraph.map(s=>[s.id,s]));
const day=86_400_000;
const clamp=(x,low,high)=>Math.min(high,Math.max(low,x));
const successIntervals=[1,3,7,14,30,60];
const masteryLimit=70;

const record = x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===null||Object.getPrototypeOf(x)===Object.prototype);
const stringId = x=>typeof x==='string'&&x.length>0&&x.length<=80;
function decimal(value) {
  if(typeof value==='number') return Number.isFinite(value)&&Math.abs(value)<=10**9?value:null;
  if(typeof value!=='string'||value.length>40) return null;
  const x = value.trim();
  if(!/^-?\d+(?:[,.]\d+)?$/u.test(x)) return null;
  const n=Number(x.replace(',','.'));
  return Number.isFinite(n)&&Math.abs(n)<=10**9?n:null;
}
function listPoints(answer,expected,ordered) {
  if(!ordered) {
    const matched=answer.filter(x=>expected.includes(x)).length;
    return Math.max(0,matched-(answer.length-matched))/expected.length;
  }
  return answer.reduce((score,id,i)=>score+(id===expected[i]?1:0),0)/expected.length;
}
const isKnownOptions=(array,ids)=>{
  if(!Array.isArray(array)||array.length>ids.size||new Set(array).size!==array.length) return false;
  return Array.from(array).every(x=>stringId(x)&&ids.has(x));
};
const hasKnownFields=(answer,fieldIds)=>record(answer)&&Object.keys(answer).length===fieldIds.length&&
  fieldIds.every(id=>Object.hasOwn(answer,id));
function gradeAllocation(answer,task) {
  const values=task.fields.map(f=>decimal(answer[f.id]));
  if(values.some(v=>!Number.isInteger(v)||v<0||v>task.total))
    return {shape:false,points:0};
  const [ads,retention,reserve]=values;
  const valid=[ads+retention+reserve===task.total,ads>=2000&&ads<=6000,retention>=2000&&retention<=6000,reserve>=2000];
  return {shape:true,points:valid.filter(Boolean).length/valid.length};
}

function gradeShape(task,rule,answer) {
  const ids=new Set(task.options?.map(o=>o.id));
  const fieldIds=task.fields?.map(f=>f.id)??[];
  switch(task.answerType) {
    case 'single': {
      const shape=stringId(answer)&&ids.has(answer);
      return {shape,points:shape&&answer===rule.expected?1:0};
    }
    case 'numeric': {
      const n=decimal(answer);
      return {shape:n!==null,points:n===rule.expected?1:0};
    }
    case 'multiple':
    case 'order': {
      const ordered=task.answerType==='order';
      const shape=isKnownOptions(answer,ids)&&answer.length>0&&(!ordered||answer.length===ids.size);
      return {shape,points:shape?listPoints(answer,rule.expected,ordered):0};
    }
    case 'mapping': {
      const shape=hasKnownFields(answer,fieldIds)&&fieldIds.every(id=>stringId(answer[id])&&ids.has(answer[id]));
      return {shape,points:shape?fieldIds.filter(id=>answer[id]===rule.expected[id]).length/fieldIds.length:0};
    }
    case 'allocation': {
      if(!hasKnownFields(answer,fieldIds)||rule.rule!=='reserve') return {shape:false,points:0};
      return gradeAllocation(answer,task);
    }
    default: throw new Error('Unsupported practice answer type');
  }
}

export function evaluatePractice(taskId,answer) {
  const task = tasksById.get(taskId);
  if(!task) return {taskId:typeof taskId==='string'?taskId.slice(0,80):'',skillId:null,passed:false,score:0,valid:false,feedback:'Задание не найдено.'};
  const base={taskId,skillId:task.skillId};
  if(task.answerType==='none') return {...base,passed:false,score:0,valid:false,feedback:'Это лаборатория. Выполни проверку в соответствующей главе кампании.'};
  const rule=solutions[taskId];
  if(!rule) throw new Error('Missing practice rule');
  const grade=gradeShape(task,rule,answer);
  if(!grade.shape) return {...base,passed:false,score:0,valid:false,feedback:'Ответ не соответствует формату. Проверь заполнение полей и попробуй снова.'};
  const passed=grade.points===1,score=Math.round(grade.points*100);
  const advice=passed?'Задание выполнено. ':score>0?'Часть ответа верна. ':'Нужно изменить решение. ';
  return {...base,passed,score,valid:true,feedback:advice+rule.reason,explanation:rule.reason,worldNote:task.worldNote,difficulty:task.difficulty};
}

/** Direct prerequisites; callers typically supply IDs whose mastery ≥ 70. */
export function readySkills(masteredIds=[]) {
  const set=new Set(masteredIds);
  return skillGraph.filter(s=>!set.has(s.id)&&s.prerequisites.every(p=>set.has(p)));
}

/** Due practice first; recommendations are ordinal and not a substitute for assessing mastery. */
export function recommendedPractice(progressBySkill={},now,track=null) {
  const time=Date.parse(now);
  if(!Number.isFinite(time)) throw new TypeError('Expected ISO timestamp');
  const mastery=Object.entries(progressBySkill).filter(([,p])=>p.mastery>=masteryLimit).map(([id])=>id);
  const unlocked=new Set([...mastery,...readySkills(mastery).map(s=>s.id)]);
  return practiceTasks
    .filter(t=>(track===null||track===t.track)&&unlocked.has(t.skillId))
    .map(task=>{
      const reviewDate=Date.parse(progressBySkill[task.skillId]?.nextReviewAt??'');
      return {task,reviewDue:Number.isFinite(reviewDate)&&reviewDate<=time,known:Number.isFinite(reviewDate)};
    })
    .sort((a,b)=>Number(b.reviewDue)-Number(a.reviewDue)||Number(a.known)-Number(b.known)||a.task.difficulty-b.task.difficulty)
    .map(({task,reviewDue})=>({task,reviewDue}));
}

/** Feed only server-graded results. now is explicit for deterministic tests and transactions. */
export function applyEvidence(previous,result,now) {
  if(!result||result.valid===false||typeof result.passed!=='boolean'||!Number.isInteger(result.score)||
    result.score<0||result.score>100||!skillById.has(result.skillId)) throw new TypeError('Expected valid graded evidence');
  const time=Date.parse(now);
  if(!Number.isFinite(time)||time<Date.parse(previous?.lastPracticedAt??'')) throw new TypeError('Expected chronological ISO timestamp');
  const difficulty=clamp(Number.isInteger(result.difficulty)?result.difficulty:skillById.get(result.skillId).difficulty,1,6);
  const assisted=Number.isInteger(result.hintsUsed)&&result.hintsUsed>0;
  const oldMastery=Number.isFinite(previous?.mastery)?clamp(previous.mastery,0,100):0;
  const previousAttempts=Number.isSafeInteger(previous?.attempts)&&previous.attempts>=0?previous.attempts:0;
  const priorStreak=Number.isSafeInteger(previous?.streak)&&previous.streak>=0?previous.streak:0;
  const sameTask=previous?.lastEvidenceId===result.taskId;
  // Rapid same-task repetition updates recency, not mastery or success spacing.
  const rehearsal=sameTask&&result.passed&&priorStreak>0&&time<Date.parse(previous.nextReviewAt??'');
  const streak=rehearsal?priorStreak:result.passed?priorStreak+1:0;
  const increment=result.passed?(assisted?9:16)+difficulty:result.score>=50?2:-8;
  const mastery=clamp(Math.round(oldMastery+(rehearsal?0:increment)),0,100);
  const days=result.passed?successIntervals[Math.min(streak,successIntervals.length)-1]:0;
  const hours=result.passed?days*24*(assisted?0.65:1):(result.score>=50?16:6);
  return {
    mastery,attempts:previousAttempts+1,streak,
    lastEvidenceId:typeof result.taskId==='string'?result.taskId:null,
    lastPracticedAt:new Date(time).toISOString(),
    nextReviewAt:rehearsal?previous.nextReviewAt:new Date(time+day*hours/24).toISOString(),
  };
}
