import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseGameCue,createGameAudio} from '../apps/web/src/game-audio.mjs';

function mockContext(state='running') {
  const audio={
    state,currentTime:8,destination:{},nodes:[],gains:[],resumes:0,closes:0,
    resume(){this.resumes++; this.state='running';return Promise.resolve()},
    close(){this.closes++;this.state='closed';return Promise.resolve()},
    createOscillator(){
      const node={
        frequency:{values:[],setValueAtTime(...args){this.values.push(args)}},
        starts:[],stops:[],disconnects:0,connected:null,
        start(at){this.starts.push(at)},stop(at){this.stops.push(at)},
        connect(other){this.connected=other},disconnect(){this.disconnects++},
      };
      this.nodes.push(node);return node;
    },
    createGain(){
      const node={gain:{ramp:[],setValueAtTime(...v){this.ramp.push(v)},exponentialRampToValueAtTime(...v){this.ramp.push(v)}},
        disconnects:0,connected:null,connect(other){this.connected=other},disconnect(){this.disconnects++},
      };
      this.gains.push(node);return node;
    },
  };
  return audio;
}

test('audio is off by default; enabling settings creates no context and never plays',()=>{
  let constructed=0; const context=mockContext('suspended');
  const audio=createGameAudio({contextFactory:()=>{constructed++;return context}});
  assert.equal(audio.prime(),false);
  assert.equal(audio.play('turn'),false);
  audio.setEnabled(true);
  assert.equal(audio.play('achievement'),false);
  assert.equal(constructed,0);
  assert.equal(audio.prime(),true);
  assert.equal(constructed,1);
  assert.equal(context.resumes,1);
  assert.equal(context.nodes.length,0);
});

test('three distinct quiet procedural cues start only after explicit play and complete under half a second',()=>{
  const signatures=[];
  for(const cue of ['turn','level','achievement']){
    const ctx=mockContext();
    const audio=createGameAudio({contextFactory:()=>ctx});
    audio.setEnabled(true);
    assert.ok(audio.prime());
    assert.ok(audio.play(cue));
    signatures.push(ctx.nodes.map(n=>n.frequency.values[0][0]));
    assert.ok(ctx.nodes.every(n=>n.starts[0]>ctx.currentTime&&n.stops[0]>n.starts[0]&&n.stops[0]-ctx.currentTime<.5));
    const maxTotalGain=ctx.gains.reduce((sum,node)=>sum+Math.max(...node.gain.ramp.map(([gain])=>gain)),0);
    assert.ok(maxTotalGain<.18);
    for(const node of ctx.nodes)node.onended();
    assert.ok(ctx.nodes.every(n=>n.disconnects===1&&n.onended===null));
    assert.ok(ctx.gains.every(g=>g.disconnects===1));
  }
  assert.equal(new Set(signatures.map(x=>JSON.stringify(x))).size,3);
});

test('replacement cue cancels outstanding voices; muting cancels and closes, reenable does not play',()=>{
  const contexts=[];
  const audio=createGameAudio({contextFactory:()=>{const context=mockContext();contexts.push(context);return context}});
  audio.setEnabled(true);audio.prime();audio.play('achievement');
  const first=contexts[0],opening=first.nodes.slice();
  assert.ok(audio.play('turn'));
  assert.ok(opening.every(node=>node.disconnects===1&&node.stops.length===2));
  audio.setEnabled(false);
  assert.equal(first.closes,1);
  assert.ok(first.nodes.every(node=>node.disconnects===1));
  assert.equal(audio.play('level'),false);
  assert.equal(audio.prime(),false);
  audio.setEnabled(true);
  assert.equal(contexts.length,1);
  assert.equal(audio.play('level'),false);
  assert.ok(audio.prime());
  assert.equal(contexts.length,2);
  assert.equal(contexts[1].nodes.length,0);
});

test('unsupported, restricted and partially failing browsers do not throw or queue audio',async()=>{
  for(const contextFactory of [()=>null,()=>{throw new Error('device')}]){
    const audio=createGameAudio({contextFactory});
    audio.setEnabled(true);
    assert.equal(audio.prime(),false);
    assert.equal(audio.play('turn'),false);
    assert.doesNotThrow(audio.dispose);
  }
  const rejected=mockContext('suspended');
  rejected.resume=()=>Promise.reject(new Error('autoplay blocked'));
  rejected.close=()=>Promise.reject(new Error('already torn down'));
  const interrupted=createGameAudio({contextFactory:()=>rejected});
  interrupted.setEnabled(true); assert.ok(interrupted.prime());
  await Promise.resolve();
  assert.equal(interrupted.play('turn'),false);
  interrupted.dispose();
  const broken=mockContext();
  const spawn=broken.createOscillator;
  broken.createOscillator=function(){if(this.nodes.length)throw new Error('allocation');return spawn.call(this)};
  const audio=createGameAudio({contextFactory:()=>broken});
  audio.setEnabled(true);audio.prime();
  assert.equal(audio.play('level'),false);
  assert.equal(broken.nodes[0].disconnects,1);
  assert.equal(audio.play('__proto__'),false);
  assert.doesNotThrow(audio.dispose);
});

test('cleanup can run before a remount; cue priority uses actual new progress only',()=>{
  const audio=createGameAudio({contextFactory:()=>mockContext()});
  audio.setEnabled(true);audio.prime();audio.play('turn');audio.dispose();
  assert.equal(audio.play('turn'),false);
  audio.setEnabled(true);
  assert.ok(audio.prime()&&audio.play('turn'));
  assert.equal(chooseGameCue(), 'turn');
  assert.equal(chooseGameCue({levelBefore:4,levelAfter:4,achievementsBefore:['first'],achievementsAfter:['first']}),'turn');
  assert.equal(chooseGameCue({levelBefore:4,levelAfter:3,achievementsAfter:['old-award']}),'turn');
  assert.equal(chooseGameCue({levelBefore:4,levelAfter:5}),'level');
  assert.equal(chooseGameCue({levelBefore:4,levelAfter:5,achievementsBefore:['first'],achievementsAfter:['first','champion']}),'achievement');
  assert.equal(chooseGameCue({achievementUnlocked:true}),'achievement');
});
