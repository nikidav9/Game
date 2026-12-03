import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticTracks,evaluateDiagnostic,getDiagnostic} from './diagnostic.mjs';
import {solutions} from './solutions.mjs';

const now='2026-12-03T11:00:00.000Z';
const yes=track=>getDiagnostic(track).tasks.map(task=>({taskId:task.id,answer:structuredClone(solutions[task.id].expected)}));
const no=track=>getDiagnostic(track).tasks.map(task=>{
  const wanted=solutions[task.id].expected;
  let answer;
  switch(task.answerType){
    case 'single': answer=task.options.find(({id})=>id!==wanted).id;break;
    case 'multiple': answer=[task.options.find(({id})=>!wanted.includes(id)).id];break;
    case 'order': answer=[...wanted.slice(1),wanted[0]];break;
    case 'numeric': answer='0';break;
    case 'mapping': answer=Object.fromEntries(task.fields.map(({id})=>[id,task.options.find(option=>option.id!==wanted[id]).id]));break;
    default: throw new Error('test needs a wrong answer fixture');
  }
  return {taskId:task.id,answer};
});

test('one short voluntary probe per authored practice direction; question payload never has answer material',()=>{
  assert.deepEqual(diagnosticTracks,['marketing','python','javascript','sql']);
  for(const track of diagnosticTracks){
    const definition=getDiagnostic(track);
    assert.equal(definition.track,track);
    assert.equal(definition.optional,true);
    assert.equal(definition.minAnswers,2);
    assert.ok(definition.tasks.length>=4&&definition.tasks.length<=5);
    for(const task of definition.tasks){
      for(const field of ['answer','expected','explanation','solution','lesson','example','hints','worldNote']){
        assert.ok(!Object.hasOwn(task,field),field);
      }
      assert.equal(task.track,track);
      assert.ok(task.prompt.length>10);
    }
    const original=definition.tasks[0].prompt;
    definition.tasks[0].prompt='not persisted';
    assert.equal(getDiagnostic(track).tasks[0].prompt,original);
  }
  assert.throws(()=>getDiagnostic('constructor'),RangeError);
  assert.throws(()=>getDiagnostic('devops'),RangeError);
});

test('evaluated difficulty is evidence-based and a small sample does not masquerade as mastery',()=>{
  for(const track of diagnosticTracks){
    const positive=evaluateDiagnostic(track,yes(track),now);
    const negative=evaluateDiagnostic(track,no(track),now);
    assert.equal(positive.score,100);
    assert.equal(positive.difficulty.level,3);
    assert.equal(negative.score,0);
    assert.equal(negative.difficulty.level,1);
    assert.ok(negative.recommendations.some(item=>item.reason==='weak-foundation'));
    assert.ok(positive.recommendations.some(item=>item.reason==='new-application'));
    assert.ok(positive.answered===positive.total);
    assert.ok(!Object.hasOwn(positive,'rank')&&!Object.hasOwn(positive,'mastery')&&!Object.hasOwn(positive,'xp'));
    for(const result of positive.results)assert.deepEqual(Object.keys(result),['taskId','skillId','score','passed']);
    for(const recommendation of positive.recommendations)assert.ok(!Object.hasOwn(recommendation,'expected'));
    const partial=evaluateDiagnostic(track,yes(track).slice(0,2),now);
    assert.equal(partial.score,100);
    assert.equal(partial.answered,2);
    assert.equal(partial.difficulty.level,2);
    assert.ok(partial.skills.some(skill=>!skill.observed&&skill.score===null&&skill.evidence===0),track);
  }
});

test('known prerequisites allow new application, poor foundations block dependent assignments even with guesses',()=>{
  const answers=yes('marketing');
  const skilled=evaluateDiagnostic('marketing',answers,now);
  assert.ok(skilled.recommendations.some(r=>r.skillId==='retention'));
  assert.ok(skilled.recommendations.some(r=>r.skillId==='forecast'));
  answers.find(x=>x.taskId==='chart-retrace').answer='w1';
  const low=evaluateDiagnostic('marketing',answers,now);
  assert.equal(low.difficulty.level,1,'a passed advanced guess does not override weak foundational evidence');
  assert.equal(low.recommendations[0].skillId,'read-table');
  for(const skill of ['funnel','retention','economics','experiment','forecast','strategy']){
    assert.ok(!low.recommendations.some(x=>x.skillId===skill),skill);
  }
});

test('diagnostic balances overdue records and a fresh application without writing study history',()=>{
  const previous={'read-table':{mastery:89,attempts:5,streak:3,lastEvidenceId:'chart-retrace',
    lastPracticedAt:'2026-11-29T11:00:00.000Z',nextReviewAt:'2026-12-02T11:00:00.000Z'},
    'data-shape':{mastery:80,nextReviewAt:'2026-12-02T10:00:00.000Z'},
  };
  const dump=JSON.stringify(previous);
  const a=evaluateDiagnostic('marketing',yes('marketing'),now,previous);
  const b=evaluateDiagnostic('marketing',yes('marketing').reverse(),new Date(now),previous);
  assert.deepEqual(a,b);
  assert.equal(JSON.stringify(previous),dump);
  assert.equal(a.recommendations[0].reason,'spaced-review');
  assert.ok(a.recommendations[0].reviewDue);
  assert.equal(a.recommendations[0].nextReviewAt,'2026-12-02T11:00:00.000Z');
  assert.ok(a.recommendations.some(x=>x.reason==='new-application'&&x.reviewDue===false));
  assert.ok(a.recommendations.every(r=>r.track==='marketing'));
  assert.ok(a.recommendations.length<=5);
});

test('numeric and partial multiple-answer grades use real rubric scores',()=>{
  const a=yes('marketing');
  a.find(item=>item.taskId==='cpa-number').answer='80,0';
  const m=evaluateDiagnostic('marketing',a,now);
  assert.equal(m.results.find(r=>r.taskId==='cpa-number').score,100);
  const b=yes('javascript');
  b.find(item=>item.taskId==='form-edge').answer=['blank'];
  const s=evaluateDiagnostic('javascript',b,now);
  assert.deepEqual(s.results.find(r=>r.taskId==='form-edge'),{taskId:'form-edge',skillId:'validation',score:50,passed:false});
  assert.equal(s.score,90);
  assert.ok(s.recommendations.some(r=>r.skillId==='validation'&&r.reason==='practice-gap'));
});

test('malformed, duplicate, foreign and forged answers cannot manufacture results',()=>{
  const valid=yes('python');
  const weird=[
    undefined,[],[valid[0]],[valid[0],valid[0]],{answers:valid},[valid[0],{...valid[1],score:100}],
    [valid[0],{taskId:'read-mobile',answer:'checkout'}],[valid[0],{taskId:'code-order-total',answer:'fake'}],
    [valid[0],{taskId:valid[1].taskId,answer:'invalid-option'}],
    [valid[0],{taskId:valid[1].taskId,answer:['retry']}],
  ];
  for(const answer of weird)assert.throws(()=>evaluateDiagnostic('python',answer,now),RangeError);
  assert.throws(()=>evaluateDiagnostic('python',valid,'bad time'),TypeError);
  assert.throws(()=>evaluateDiagnostic('python',valid,now,[]),TypeError);
});
