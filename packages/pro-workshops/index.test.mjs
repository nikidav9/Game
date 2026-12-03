import test from 'node:test';
import assert from 'node:assert/strict';
import {proWorkshops,proWorkshopTasks} from '../../content/pro-workshops.mjs';
import {skillGraph} from '../../content/practice-bank.mjs';
import {solutions} from './solutions.mjs';
import {evaluateProWorkshop} from './index.mjs';

test('workshops follow a stable sequence, use existing skills and have graders separate from public data',()=>{
  assert.equal(proWorkshops.length,3);
  assert.equal(proWorkshopTasks.length,12);
  assert.equal(new Set(proWorkshopTasks.map(t=>t.id)).size,12);
  assert.equal(Object.keys(solutions).length,12);
  for(const w of proWorkshops){
    assert.equal(w.taskIds.length,4);
    assert.ok(w.brief&&w.tools.length===3);
    w.taskIds.forEach((id,i)=>{
      const t=proWorkshopTasks.find(t=>t.id===id);
      assert.equal(t.stage,i+1);assert.equal(t.track,w.track);assert.equal(t.workshopId,w.id);
      assert.ok(t.lesson&&t.hints.length&&t.worldNote);
      assert.ok(skillGraph.some(s=>s.id===t.skillId&&s.tracks.includes(t.track)));
      assert.ok(!('expected' in t)&&!('solution' in t));
      assert.ok(evaluateProWorkshop(t.id,solutions[t.id].expected).passed);
    });
  }
});
test('cohort arithmetic is computed with accrued contribution, not cash receipts',()=>{
  const cost=12000, total=18400, customers=80;
  const actual=evaluateProWorkshop('pro-net-channel',total-cost);
  assert.equal(actual.score,100);
  assert.equal(evaluateProWorkshop('pro-net-channel',total).passed,false);
  const stress=total/customers-cost/customers*1.35;
  assert.equal(stress,27.5);
  assert.equal(evaluateProWorkshop('pro-stress-cac','27,50').passed,true);
  assert.equal(evaluateProWorkshop('pro-stress-cac','27,50 ₽').valid,false);
  assert.equal(evaluateProWorkshop('pro-cohort-maturity',['search-a','social-a','search-b']).passed,false);
});
test('relational and release decisions reject malformed and partial responses',()=>{
  assert.equal(evaluateProWorkshop('pro-kettle-contribution',(4-1)*(550-380)-450).passed,true);
  assert.equal(evaluateProWorkshop('pro-fanout-detect','two').passed,false);
  assert.equal(evaluateProWorkshop('pro-fanout-repair',['orders','final','products','audit']).score,50);
  assert.equal(evaluateProWorkshop('pro-release-critical',{double:'hold',missing:'hold',stable:'expand'}).score,67);
  assert.equal(evaluateProWorkshop('pro-release-critical',{double:'rollback'}).valid,false);
  assert.equal(evaluateProWorkshop('pro-release-regression',['double','double']).valid,false);
  assert.equal(evaluateProWorkshop('none',null).valid,false);
});
