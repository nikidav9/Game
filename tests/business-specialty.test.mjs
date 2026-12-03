import test from 'node:test';
import assert from 'node:assert/strict';
import {businessTracks,businessModels} from '../content/specialty-business.mjs';

const recoveryPaths={
  uxui:['guess','hierarchy','static','audit','recover','pilot'],
  'product-manager':['evidence','inline','hype','ab','repair','guard'],
  founder:['pilot','tier','advance','hero','reschedule','repair'],
};
function run(id,choices) {
  const model=businessModels[id];
  let state=structuredClone(model.initial);
  return choices.map((optionId,i)=>state=model.step(state,{chapter:i+1,period:i,optionId}));
}
test('three business worlds have distinct metrics and six narrative episodes each',()=>{
  assert.deepEqual(Object.keys(businessTracks),Object.keys(businessModels));
  const allMetrics=new Set();
  for(const [id,track] of Object.entries(businessTracks)){
    assert.equal(track.chapters.length,6);
    assert.ok(track.title&&track.company&&track.target&&track.period);
    assert.deepEqual(Object.keys(track.metricLabels).sort(),Object.keys(businessModels[id].initial.metrics).sort());
    const metricSet=Object.keys(track.metricLabels).sort().join(',');
    assert.ok(!allMetrics.has(metricSet));allMetrics.add(metricSet);
    assert.ok(Object.keys(track.metricLabels).filter(metric=>
      Object.values(businessTracks).filter(world=>Object.hasOwn(world.metricLabels,metric)).length===1).length>=3);
    const ids=new Set();
    for(const c of track.chapters){
      assert.ok(c.title&&c.brief&&c.lesson&&c.lab.prompt&&c.npc);
      assert.ok(!ids.has(c.id));ids.add(c.id);
      assert.equal(new Set(c.choices.map(ch=>ch.id)).size,3);
      assert.ok(c.choices.every(ch=>ch.label&&ch.explanation));
      if(c.lab.table) assert.ok(c.lab.table.rows.every(r=>r.length===c.lab.table.columns.length));
    }
  }
});
test('all worlds support two different successful approaches, bad choices lead to failure',()=>{
  for(const [id,track] of Object.entries(businessTracks)){
    const runChoices=n=>run(id,track.chapters.map(c=>c.choices[n].id));
    const a=runChoices(0),b=runChoices(1),bad=runChoices(2);
    assert.ok(a.at(-1).goal&&b.at(-1).goal,id);
    assert.notDeepEqual(a.at(-1).metrics,b.at(-1).metrics);
    assert.ok(!bad.at(-1).goal&&bad.at(-1).risk,id);
    assert.ok(!a.slice(0,-1).some(stage=>stage.goal));
    assert.deepEqual(a,runChoices(0));
  }
});
test('each campaign can recover from a modeled crisis without guaranteed success',()=>{
  for(const [id,choices] of Object.entries(recoveryPaths)){
    const records=run(id,choices);
    assert.ok(records.some(stage=>stage.risk),id);
    assert.equal(records.at(-1).risk,false);
    assert.ok(records.at(-1).goal,id);
    assert.notDeepEqual(records.at(-1).metrics,businessModels[id].initial.metrics);
    assert.ok(records.some(stage=>stage.feedback.length>100),id);
  }
});
test('step only accepts authored choices and never mutates prior state',()=>{
  for(const [id,track] of Object.entries(businessTracks)){
    const model=businessModels[id], saved=structuredClone(model.initial);
    assert.throws(()=>model.step(model.initial,{chapter:1,optionId:'not-a-choice'}),RangeError);
    model.step(model.initial,{chapter:1,optionId:track.chapters[0].choices[0].id});
    assert.deepEqual(model.initial,saved);
  }
});
