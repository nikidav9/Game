import {proWorkshopTasks} from '../../content/pro-workshops.mjs';
import {solutions} from './solutions.mjs';

const tasksById=new Map(proWorkshopTasks.map(task=>[task.id,task]));
const isObject=x=>x!==null&&typeof x==='object'&&[null,Object.prototype].includes(Object.getPrototypeOf(x));
function asNumber(value) {
  if(typeof value==='number') return Number.isFinite(value)&&Math.abs(value)<=1e9?value:null;
  if(typeof value!=='string'||value.length>40||!/^[-+]?\d+(?:[,.]\d+)?$/u.test(value.trim())) return null;
  const n=Number(value.trim().replace(',','.'));
  return Number.isFinite(n)&&Math.abs(n)<=1e9?n:null;
}
function checkedPoints(answer,task,expected) {
  const options=new Set(task.options?.map(o=>o.id));
  const fieldIds=task.fields?.map(f=>f.id)??[];
  switch(task.answerType) {
    case 'single':
      if(!options.has(answer)) return null;
      return Number(answer===expected);
    case 'numeric': {
      const n=asNumber(answer);
      return n===null?null:Number(n===expected);
    }
    case 'multiple':
    case 'order': {
      if(!Array.isArray(answer)||answer.length===0||answer.length>options.size||
        new Set(answer).size!==answer.length||!Array.from(answer).every(id=>options.has(id))) return null;
      if(task.answerType==='order') {
        if(answer.length!==expected.length) return null;
        return answer.filter((id,i)=>id===expected[i]).length/expected.length;
      }
      const correct=answer.filter(id=>expected.includes(id)).length;
      return Math.max(0,correct-(answer.length-correct))/expected.length;
    }
    case 'mapping':
      if(!isObject(answer)||fieldIds.length!==Object.keys(answer).length||
        !fieldIds.every(id=>Object.hasOwn(answer,id)&&options.has(answer[id]))) return null;
      return fieldIds.filter(id=>answer[id]===expected[id]).length/fieldIds.length;
    default: throw new Error('Unsupported Pro workshop answer type');
  }
}

/** Server must check entitlement before handing out a task or invoking this grader. */
export function evaluateProWorkshop(taskId,answer) {
  const task=tasksById.get(taskId);
  if(!task) return {taskId:typeof taskId==='string'?taskId.slice(0,100):'',skillId:null,passed:false,valid:false,score:0,feedback:'Практикум не найден.'};
  const base={taskId,skillId:task.skillId};
  const solution=solutions[taskId];
  if(!solution) throw new Error('Missing Pro workshop solution');
  const points=checkedPoints(answer,task,solution.expected);
  if(points===null) return {...base,passed:false,valid:false,score:0,feedback:'Заполни ответ в указанном формате без повторов.'};
  const score=Math.round(points*100), passed=points===1;
  return {...base,valid:true,passed,score,difficulty:task.difficulty,worldNote:task.worldNote,
    explanation:solution.explanation,
    feedback:(passed?'Решение принято. ':score>0?'Часть решения верна. ':'Проверь решение ещё раз. ')+solution.explanation};
}
