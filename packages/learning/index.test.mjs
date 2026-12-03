import { test } from 'node:test';
import assert from 'node:assert/strict';
import { practiceTasks, skillGraph } from '../../content/practice-bank.mjs';
import { techTracks } from '../../content/tech-tracks.mjs';
import { evaluatePractice, applyEvidence, readySkills, recommendedPractice } from './index.mjs';
import { solutions } from './solutions.mjs';

const validAllocation={ads:4000,retention:2000,reserve:4000};
const time='2026-03-01T10:00:00Z';
test('every activity has unique IDs, linked skill and complete authored content; all 25 types represented',()=>{
  const ids=new Set(), types=new Set(), testedSkills=new Set();
  for(const task of practiceTasks){
    assert.ok(!ids.has(task.id));ids.add(task.id);types.add(task.kind);testedSkills.add(task.skillId);
    assert.ok(skillGraph.some(s=>s.id===task.skillId&&s.tracks.includes(task.track)),task.id);
    assert.ok(task.lesson&&task.prompt&&task.hints.length&&task.worldNote);
    assert.ok(task.difficulty>=1&&task.difficulty<=6);
    assert.equal('expected' in task,false);
    if(task.answerType==='none'){
      const {trackId,chapterId}=task.activity;
      assert.ok(techTracks[trackId].chapters.some(c=>c.id===chapterId),task.id);
      assert.equal(evaluatePractice(task.id,null).valid,false);
    } else {
      const expected=solutions[task.id]?.expected??validAllocation;
      assert.ok(evaluatePractice(task.id,expected).passed,task.id);
    }
  }
  assert.equal(types.size,25);
  assert.equal(Object.keys(solutions).length,practiceTasks.filter(p=>p.answerType!=='none').length);
  assert.deepEqual(testedSkills,new Set(skillGraph.map(s=>s.id)));
});
test('skill prerequisites are valid and acyclic',()=>{
  const all=skillGraph.map(s=>s.id);assert.equal(new Set(all).size,all.length);
  assert.ok(skillGraph.flatMap(s=>s.prerequisites).every(p=>all.includes(p)));
  const unlocked = new Set();
  for(let i=0;i<all.length;i++)for(const s of readySkills(unlocked)) unlocked.add(s.id);
  assert.equal(unlocked.size,all.length);
  assert.ok(!readySkills([]).some(s=>s.id==='funnel'));
  assert.ok(readySkills(['segment','read-table']).some(s=>s.id==='funnel'));
});
test('select, numeric, matching and order shapes reject malformed and repeated entries',()=>{
  assert.equal(evaluatePractice('missing','x').valid,false);
  assert.equal(evaluatePractice('segment-need','x').valid,false);
  assert.equal(evaluatePractice('cpa-number','80,0').passed,true);
  for(const value of [null,'','0x50','8e1','80₽',Infinity,{},[80]]) {
    assert.equal(evaluatePractice('cpa-number',value).valid,false);
  }
  assert.equal(evaluatePractice('funnel-compare',['hours','hours']).valid,false);
  assert.equal(evaluatePractice('funnel-compare',['hours']).score,50);
  assert.equal(evaluatePractice('funnel-compare',['hours','promise','bids']).score,50);
  assert.equal(evaluatePractice('metric-matching',{view:'ctr',visit:'cr'}).valid,false);
  assert.equal(evaluatePractice('metric-matching',{view:'ctr',visit:'cr',click:'ctr'}).score,67);
  assert.equal(evaluatePractice('funnel-order',['open','cart']).valid,false);
  assert.equal(evaluatePractice('funnel-order',['cart','open','submit','paid']).score,50);
});
test('allocation accepts distinct viable strategies and tests reserve/total independently',()=>{
  for(const answer of [validAllocation,{ads:2000,retention:6000,reserve:2000},{ads:6000,retention:2000,reserve:2000}]) {
    assert.equal(evaluatePractice('allocate-quarter',answer).passed,true);
  }
  assert.equal(evaluatePractice('allocate-quarter',{ads:5000,retention:4000,reserve:1000}).score,75);
  assert.equal(evaluatePractice('allocate-quarter',{ads:3000,retention:3000,reserve:3000}).score,75);
  assert.equal(evaluatePractice('allocate-quarter',{ads:4000.5,retention:2000,reserve:4000}).valid,false);
});
test('intervals deterministic and chronological, failures schedule earlier review',()=>{
  const evidence=evaluatePractice('segment-need','morning');
  const first=applyEvidence(null,evidence,time);
  assert.deepEqual(first,{mastery:17,attempts:1,streak:1,lastEvidenceId:'segment-need',lastPracticedAt:'2026-03-01T10:00:00.000Z',nextReviewAt:'2026-03-02T10:00:00.000Z'});
  const rapid=applyEvidence(first,evidence,'2026-03-01T11:00:00Z');
  assert.equal(rapid.mastery,first.mastery);
  assert.equal(rapid.nextReviewAt,first.nextReviewAt);
  const review=applyEvidence(rapid,evidence,'2026-03-02T10:00:00Z');
  assert.equal(review.nextReviewAt,'2026-03-05T10:00:00.000Z');
  const failure=applyEvidence(review,evaluatePractice('segment-need','age'),'2026-03-03T10:00:00Z');
  assert.equal(failure.nextReviewAt,'2026-03-03T16:00:00.000Z');
  assert.equal(failure.streak,0);
  assert.ok(failure.mastery<review.mastery);
  assert.ok(applyEvidence(null,{...evidence,hintsUsed:1},time).mastery<first.mastery);
  assert.throws(()=>applyEvidence(first,evidence,'2026-02-26T10:00:00Z'));
  assert.throws(()=>applyEvidence(first,evaluatePractice('segment-need','bad-id'),time));
});
test('recommendations surface due tasks without changing progress',()=>{
  const progress={segment:{mastery:80,nextReviewAt:'2026-03-01T09:00:00Z'},'read-table':{mastery:71,nextReviewAt:'2026-03-18T10:00:00Z'}};
  const items=recommendedPractice(progress,time,'marketing');
  assert.equal(items[0].task.id,'segment-need');
  assert.equal(items[0].reviewDue,true);
  assert.ok(items.some(x=>x.task.skillId==='funnel'));
  assert.ok(items.every(x=>x.task.track==='marketing'));
  assert.ok(!items.some(x=>x.task.skillId==='strategy'));
});
