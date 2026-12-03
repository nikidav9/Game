import assert from 'node:assert/strict';
import test from 'node:test';
import {createExperience} from '../apps/api/src/experience.mjs';
import {advancedPractice} from '../content/advanced-practice.mjs';
import {evaluatePractice} from '../packages/learning/index.mjs';
import {solutions} from '../packages/learning/solutions.mjs';

const cases={
  'cafe-reserve-choice':['sign','maps'],
  'cafe-paid-cohort':[32,36],
  'python-import-boundaries':[['decimal','zero','blank','repeat'],['decimal','zero','blank','append']],
  'python-controlled-release':[['base','shadow','pilot','expand'],['base','pilot','shadow','expand']],
  'js-request-race':['timestamp','arrived'],
  'js-checkout-state-map':[{confirmed:'receipt',address:'preserve',unknown:'retry'},{confirmed:'receipt',address:'preserve',unknown:'clear'}],
  'sql-join-paid-total':[1350,1270],
  'sql-experiment-bias':[['bydevice','rerun'],['winner','cut']],
};

test('eight advanced cases cover four tracks and recognize correct and plausible wrong answers',()=>{
  assert.equal(advancedPractice.length,8);
  assert.deepEqual(Object.fromEntries(['marketing','python','javascript','sql'].map(track=>[track,advancedPractice.filter(task=>task.track===track).length])),{marketing:2,python:2,javascript:2,sql:2});
  assert.equal(new Set(advancedPractice.map(t=>t.answerType)).size,5);
  for(const task of advancedPractice){
    const [right,wrong]=cases[task.id];
    assert.equal(task.difficulty,5,task.id);
    assert.ok(task.hints.length>=2,task.id);
    if(task.rows)assert.ok(task.rows.every(row=>row.length===task.columns.length),task.id);
    const correct=evaluatePractice(task.id,right);
    assert.equal(correct.passed,true,task.id);
    assert.equal(correct.score,100,task.id);
    assert.ok(correct.explanation.length>=50,task.id);
    const incorrect=evaluatePractice(task.id,wrong);
    assert.equal(incorrect.valid,true,task.id);
    assert.equal(incorrect.passed,false,task.id);
    assert.ok(incorrect.score<100,task.id);
  }
});

test('public practice catalogue serves all cases without answer keys, graded reasons or unrevealed hints',async()=>{
  const {publicRoute}=createExperience(null);
  const {status,data}=await publicRoute({method:'GET',path:'/learning/tasks'});
  assert.equal(status,200);
  const advanced=data.filter(task=>Object.hasOwn(cases,task.id));
  assert.equal(advanced.length,8);
  for(const task of advanced){
    const body=JSON.stringify(task);
    const privateTask=advancedPractice.find(entry=>entry.id===task.id);
    assert.ok(task.prompt&&task.lesson,task.id);
    assert.equal(task.hintCount,privateTask.hints.length,task.id);
    for(const key of ['hints','expected','answer','solution','reason','grade','rubric']){
      assert.equal(Object.hasOwn(task,key),false,task.id+': '+key);
    }
    assert.ok(!body.includes(solutions[task.id].reason),task.id);
    assert.ok(privateTask.hints.every(hint=>!body.includes(hint)),task.id);
  }
});
