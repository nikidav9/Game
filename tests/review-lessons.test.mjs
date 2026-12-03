import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewLessons} from '../content/review-lessons.mjs';
import {practiceTasks} from '../content/practice-bank.mjs';
import {professions} from '../content/catalog.mjs';
import {glossary} from '../content/marketing.mjs';

const expectedTracks=['marketing','python','javascript','sql','uxui','devops','product-manager','founder','security'];
test('stable glossary references cover every playable career cluster',()=>{
  const ids=new Set();
  const skills=new Map(expectedTracks.map(t=>[t,0]));
  const knownTracks=new Set(professions.map(p=>p.id));
  const practices=new Set(practiceTasks.map(t=>t.id));
  for(const entry of reviewLessons){
    assert.match(entry.id,/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
    assert.ok(!ids.has(entry.id),entry.id);ids.add(entry.id);
    assert.ok(entry.tracks.length>0&&new Set(entry.tracks).size===entry.tracks.length);
    for(const track of entry.tracks){assert.ok(knownTracks.has(track),track);skills.set(track,skills.get(track)+1);}
    assert.ok(entry.practiceIds.length>0&&new Set(entry.practiceIds).size===entry.practiceIds.length);
    for(const id of entry.practiceIds) assert.ok(practices.has(id),id);
    for(const label of ['term','definition','example','mistake']) assert.ok(entry[label].trim().length>=10,label);
  }
  assert.ok(ids.size>=25);
  assert.ok([...skills.values()].every(count=>count>=3));
});
test('new quick references do not duplicate labels in the original metrics glossary',()=>{
  const labels=new Set(glossary.flatMap(x=>[x.term,x.name]).map(label=>label.toLocaleLowerCase('ru')));
  const newLabels=reviewLessons.map(x=>x.term.toLocaleLowerCase('ru'));
  assert.equal(new Set(newLabels).size,newLabels.length);
  assert.ok(newLabels.every(label=>!labels.has(label)));
});
