import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceWorld,initialWorld,MAX_AD_CAMPAIGNS} from '../packages/world-engine/marketing.mjs';

const line=(id,overrides={})=>({id,name:'План '+id,audience:'neighbors',channel:'local',offer:'quality',budget:3600,active:true,...overrides});
const submit=(world,campaigns,overrides={})=>advanceWorld(world,{campaigns,retention:'loyalty',strategy:'balanced',...overrides});
const metrics=world=>world.history[0].metrics;
const sum=(list,field)=>list.reduce((n,row)=>n+row[field],0);
const sorted=list=>[...list].sort((a,b)=>a.id.localeCompare(b.id));
const legacy={audience:'neighbors',channel:'local',offer:'quality',budget:0,retention:'loyalty',strategy:'balanced'};

test('parallel campaigns charge exact active spend with one shared visit/demand/cash/XP cycle',()=>{
  const world=initialWorld({dailyCapacity:14});
  const campaigns=[line('local',{budget:16000}),line('search',{audience:'office',channel:'search',offer:'combo',budget:17000}),
    line('paused',{channel:'social',budget:49_999,active:false})];
  const next=submit(world,campaigns), m=metrics(next);
  assert.deepEqual(submit(JSON.parse(JSON.stringify(world)),campaigns),next);
  assert.equal(world.week,0);
  assert.equal(next.week,1);
  assert.equal(next.history.length,1);
  assert.deepEqual(next.progression,[1]);
  assert.ok([55,100].includes(next.xp));
  assert.equal(m.spend,33000);
  assert.equal(m.operatingCosts,22000);
  assert.equal(m.retentionCosts,430);
  assert.equal(m.organic,84);
  assert.equal(m.returning,3);
  assert.equal(m.capacityLost>0,true);
  assert.equal(m.visitors,14*7);
  assert.equal(m.visitors,m.organic+m.returning+m.conversions);
  for(const field of ['spend','impressions','clicks','conversions','attributedRevenue'])assert.equal(sum(m.campaigns,field),m[field]);
  assert.ok(m.campaigns[0].conversions>0&&m.campaigns[1].conversions>0);
  assert.equal(m.profit,m.grossProfit-m.operatingCosts-m.retentionCosts-m.spend);
  assert.equal(next.cash,m.profit);
  assert.equal(next.budget,17000);
  assert.equal(next.history[0].decision.campaigns[2].budget,49999);
  assert.deepEqual(m.campaigns[2],{id:'paused',name:'План paused',channel:'social',active:false,spend:0,impressions:0,
    clicks:0,conversions:0,ctr:null,cpc:null,cpa:null,roas:null,attributedRevenue:0,comparison:null});
});

test('same creative across rows shares saturation and rounding and was used only once',()=>{
  const world=initialWorld();
  const whole=submit(world,[line('all',{budget:12040})]);
  const parts=[line('a',{budget:5000}),line('b',{budget:42}),line('c',{budget:2998}),line('d',{budget:4000})];
  const split=submit(world,parts), reordered=submit(world,[...parts].reverse());
  for(const field of ['impressions','clicks','conversions','capacityLost','profit','revenue']) assert.equal(metrics(split)[field],metrics(whole)[field]);
  assert.deepEqual(sorted(metrics(split).campaigns),sorted(metrics(reordered).campaigns));
  assert.deepEqual(split.channels,whole.channels);
  assert.deepEqual(split.creativeRuns,{'local:neighbors:quality':1});
  const separate=submit(world,[line('a',{budget:6020}),line('b',{channel:'social',budget:6020})]);
  assert.notEqual(metrics(separate).impressions,metrics(whole).impressions);
});

test('SEO stays attributed to the old campaign and offer after switching it off or back to classic',()=>{
  const world=initialWorld({seoDelay:1});
  const running=submit(world,[line('search-map',{channel:'seo',offer:'quality',budget:6800}),line('local',{budget:2500})]);
  assert.equal(metrics(running).campaigns[0].spend,6800);
  assert.equal(metrics(running).campaigns[0].impressions,0);
  assert.equal(metrics(running).campaigns[0].roas,0);
  const resumed=submit(running,[line('search-map',{channel:'local',budget:50,active:false})]);
  const report=metrics(resumed), [delayed]=report.delayedSeoCampaigns;
  assert.equal(report.campaigns[0].conversions,0);
  assert.equal(report.currentConversions,0);
  assert.equal(report.spend,0);
  assert.equal(report.roas,null);
  assert.equal(delayed.id,'search-map');
  assert.equal(delayed.name,'План search-map');
  assert.equal(delayed.spend,6800);
  assert.ok(delayed.conversions>0);
  assert.equal(delayed.conversions,report.seoConversions);
  assert.equal(delayed.attributedRevenue,delayed.conversions*482);
  assert.equal(delayed.attributedRevenue,report.attributedRevenue);
  const classic=metrics(advanceWorld(running,{...legacy,offer:'discount'}));
  assert.equal(classic.delayedSeoCampaigns[0].id,'search-map');
  assert.equal(classic.delayedSeoCampaigns[0].attributedRevenue,classic.seoConversions*482);
});

test('one AB experiment per immediate campaign shares overall capacity and records round budgets exactly',()=>{
  const next=submit(initialWorld({dailyCapacity:13}),[
    line('local',{budget:5999}),line('social',{channel:'social',budget:4301}),line('map',{channel:'seo',budget:1100}),
  ],{strategy:'experiment'});
  const report=metrics(next);
  assert.equal(report.comparison,null);
  assert.equal(report.campaigns[2].comparison,null);
  for(const row of report.campaigns.slice(0,2)){
    assert.equal(row.comparison.length,2);
    assert.notEqual(row.comparison[0].offer,row.comparison[1].offer);
    assert.equal(sum(row.comparison,'cost'),row.spend);
    for(const field of ['impressions','clicks','conversions'])assert.equal(sum(row.comparison,field),row[field]);
  }
});

test('portfolio input rejects overstated active budgets and strictly validates row shape, names, IDs and types',()=>{
  const w=initialWorld({maximumWeeklyAdBudget:8000});
  assert.equal(metrics(submit(w,[])).spend,0);
  assert.equal(metrics(submit(w,[line('a',{budget:1_000_000_000,active:false})])).spend,0);
  assert.equal(metrics(submit(w,[line('a',{budget:8000})])).spend,8000);
  for(const campaigns of [
    null,Array(2),[line('dup'),line('dup')],
    [line('a',{budget:4001}),line('b',{budget:4000})],
    [line('a',{name:'\ud800'})],[line('a',{name:'a\0'})],[line('_')],[line('x'.repeat(41))],
    [line('a',{budget:4.44})],[line('a',{budget:-1})],[line('a',{budget:'3600'})],
    [line('a',{active:'false'})],[line('a',{channel:'counterfeit'})],[line('a',{custom:true})],
    Array.from({length:MAX_AD_CAMPAIGNS+1},(_,i)=>line('row'+i)),
  ])assert.throws(()=>submit(w,campaigns));
  assert.throws(()=>submit(w,[],{unknown:true}));
  assert.throws(()=>submit(w,[],{strategy:'made-up'}));
  const crisis={...w,crisis:true};
  assert.throws(()=>submit(crisis,[line('a',{budget:2600}),line('b',{budget:2600})]),/5000/);
  const safe=submit(crisis,[line('a',{budget:2600}),line('b',{budget:50000,active:false})],{strategy:'recover'});
  assert.equal(metrics(safe).spend,2600);
});

test('splitting duplicate SEO campaigns cannot inflate delayed return by rounding',()=>{
  const world=initialWorld({seoDelay:1});
  const one=submit(world,[line('a',{channel:'seo',budget:12040})]);
  const duplicate=submit(world,[line('a',{channel:'seo',budget:8003}),line('b',{channel:'seo',budget:4037})]);
  const singleMetrics=metrics(submit(one,[])), duplicateMetrics=metrics(submit(duplicate,[]));
  for(const field of ['impressions','clicks','conversions','seoCost','seoConversions','profit','attributedRevenue'])
    assert.equal(singleMetrics[field],duplicateMetrics[field]);
  assert.equal(duplicateMetrics.delayedSeoCampaigns.length,2);
});
