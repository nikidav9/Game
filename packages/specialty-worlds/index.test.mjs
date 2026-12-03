import test from 'node:test';
import assert from 'node:assert/strict';
import {specialtyWorlds as publicTracks} from '../../content/specialty-worlds.mjs';
import {specialtyWorlds,createSpecialtyWorld,advanceSpecialtyWorld} from './index.mjs';

const ids=['uxui','devops','product-manager','founder','security'];
const course=id=>specialtyWorlds[id];
const play=(state,index)=>{
  const candidates=course(state.trackId).chapters[state.chapter-1].choices;
  return advanceSpecialtyWorld(state,{optionId:candidates[index<0?candidates.length-1:index].id});
};
const run=(id,path)=>path.reduce(play,createSpecialtyWorld(id));

test('each public specialty contains six complete Russian lessons with playable choices',()=>{
  assert.equal(specialtyWorlds,publicTracks);
  assert.deepEqual(Object.keys(specialtyWorlds),ids);
  for(const id of ids){
    const definition=course(id), initial=createSpecialtyWorld(id);
    assert.ok(definition.job.length&&definition.company.length&&definition.target.length);
    assert.equal(definition.chapters.length,6);
    assert.equal(new Set(definition.chapters.map(({id})=>id)).size,6);
    assert.deepEqual(Object.keys(initial.metrics).sort(),Object.keys(definition.metricLabels).sort());
    for(const unit of definition.chapters){
      assert.ok(unit.brief.length>30&&unit.lesson.length>50&&unit.lab.prompt.length>10);
      assert.equal(unit.lab.kind,'decision');
      assert.ok(unit.skills.length>=3&&unit.choices.length>=2);
      assert.equal(new Set(unit.choices.map(({id})=>id)).size,unit.choices.length);
    }
  }
});

test('best-known and poor approaches lead to distinctive endings and measurable results',()=>{
  for(const id of ids){
    const strongest=run(id,[0,0,0,0,0,0]), weakest=run(id,[-1,-1,-1,-1,-1,-1]);
    assert.equal(strongest.status,'complete',id);
    assert.equal(strongest.ending,'success',id);
    assert.equal(weakest.ending,'struggling',id);
    assert.ok(weakest.history.some(report=>report.outcome==='crisis'),id);
    assert.notDeepEqual(strongest.metrics,weakest.metrics,id);
    assert.equal(strongest.report,strongest.history[0]);
  }
});

test('all 2,315 decision routes preserve valid state and each world permits a genuine crisis-to-success route',()=>{
  let grandTotal=0;
  for(const id of ids){
    let recoveries=0, success=0, routes=0;
    const chapters=course(id).chapters;
    const visit=s=>{
      if(s.status==='complete'){
        routes++;
        assert.deepEqual(s.history.map(r=>r.chapter),chapters.map(c=>c.id).reverse());
        assert.equal(s.period,chapters.length);
        for(const report of s.history){
          assert.equal(typeof report.feedback,'string');
          assert.ok(report.feedback.length>35);
          assert.ok(Object.values(report.metrics).every(n=>n===null||Number.isFinite(n)),id);
        }
        if(s.ending==='success'){
          success++;
          if(s.history.some(r=>r.outcome==='recovery')) recoveries++;
        }
        return;
      }
      for(const index of chapters[s.chapter-1].choices.keys())visit(play(s,index));
    };
    visit(createSpecialtyWorld(id));
    grandTotal+=routes;
    assert.ok(success>1&&recoveries>0,id);
    assert.ok(success<routes,id);
  }
  assert.equal(grandTotal,2315);
});

test('pure deterministic turns preserve the prior saved version and reject invalid future options',()=>{
  for(const id of ids){
    const s=createSpecialtyWorld(id);
    const serialized=JSON.stringify(s);
    assert.deepEqual(play(s,0),play(JSON.parse(serialized),0));
    assert.equal(JSON.stringify(s),serialized);
    assert.equal(play(s,0).period,1);
    assert.equal(play(s,0).chapter,2);
    assert.throws(()=>advanceSpecialtyWorld(s,{optionId:'not-an-option'}),RangeError);
    assert.throws(()=>play({...s,period:20},0),RangeError);
    assert.throws(()=>play(run(id,[0,0,0,0,0,0]),0),RangeError);
  }
  assert.throws(()=>createSpecialtyWorld('missing'),RangeError);
});

test('DevOps simulation factors latency spikes, queue handling, releases, cost and a real restore exercise into success',()=>{
  const top=run('devops',[0,0,0,0,0,0]);
  const noDrill=run('devops',[0,0,0,0,1,0]);
  const broadRelease=run('devops',[0,0,1,0,0,0]);
  const retries=run('devops',[0,0,0,1,0,0]);
  assert.ok(top.metrics.errorRate<=.005&&top.metrics.availability>=.996);
  assert.ok(top.metrics.cost>0&&top.metrics.cost<130000);
  assert.ok(broadRelease.metrics.changeFailureRate>top.metrics.changeFailureRate);
  assert.ok(retries.metrics.queueDepth>top.metrics.queueDepth);
  assert.ok(retries.metrics.latencyMs>top.metrics.latencyMs);
  assert.equal(noDrill.ending,'struggling');
  assert.match(noDrill.report.feedback,/не проверялось/);
  assert.ok(noDrill.metrics.backupAgeHours>top.metrics.backupAgeHours);
});

test('defensive security measures are evidenced by read-only synthetic scenarios, not simulated intrusions',()=>{
  const track=course('security');
  const logTable=track.chapters.find(c=>c.id==='signals').lab.table;
  assert.ok(logTable.columns.length===3&&logTable.rows.length===3);
  assert.ok(track.chapters.some(c=>c.lesson.includes('синтетическим журналом только на чтение')));
  assert.ok(track.chapters.every(c=>c.lab.kind==='decision'));
  const protectedWorld=run('security',[0,0,0,0,0,0]);
  const pendingIdentity=run('security',[0,0,1,0,0,0]);
  const unreviewedAlerts=run('security',[0,0,0,1,0,0]);
  assert.equal(pendingIdentity.ending,'struggling');
  assert.ok(pendingIdentity.metrics.strongAuthCoverage<protectedWorld.metrics.strongAuthCoverage);
  assert.ok(unreviewedAlerts.metrics.unresolvedAlerts>protectedWorld.metrics.unresolvedAlerts);
  assert.ok(unreviewedAlerts.metrics.exposure>protectedWorld.metrics.exposure);
});
