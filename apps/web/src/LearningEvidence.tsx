import {chapters as marketingChapters} from '../../../content/marketing.mjs';
import {techTracks} from '../../../content/tech-tracks.mjs';
import {marketingWorlds} from '../../../content/marketing-worlds.mjs';
import {specialtyWorlds} from '../../../content/specialty-worlds.mjs';
const allTracks={...techTracks,...marketingWorlds,...specialtyWorlds};
const m=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const asNumber=(v:unknown)=>typeof v==='number'&&Number.isInteger(v)?v:undefined;
const cafeSkills=[['Сегментация','Позиционирование'],['CTR','CPA'],['ROAS','ROMI','Точка безубыточности'],['CAC','LTV','Удержание'],['A/B-тестирование','Конкурентный анализ'],['Прогнозирование','Планирование']];
const rankOf=(skills:number,projects:number,verified:number):string=>
  projects>=3&&skills>=20&&verified>=6?'Учебный Junior+':
  projects>=1&&skills>=7?'Учебный Junior':
  skills>=3?'Стажёр':'Новичок';

export function summarizeEvidence(worlds:unknown[]) {
  const unique=new Map<string, {chapter:string;topic:string;skills:string[];verified:boolean}>();
  const completedTracks=new Set<string>();
  const practice=new Set<string>();
  for(const entry of worlds) {
    const world=m(m(entry).state);
    const trackId=typeof world.trackId==='string'?world.trackId:'marketing';
    const technical=Object.hasOwn(allTracks,trackId)?allTracks[trackId as keyof typeof allTracks]:null;
    const history=Array.isArray(world.history)?world.history:[];
    if(world.status==='won'||world.status==='complete'||world.status==='completed'){
      completedTracks.add(trackId);
    }
    for(const entry of history) {
      const report=m(entry);
      const n=asNumber(report.chapter)??(technical&&typeof report.chapter==='string' ? technical.chapters.findIndex((c:{id:string})=>c.id===report.chapter)+1 : undefined);
      if(!n||n<1)continue;
      const chapter=technical?.chapters[n-1]??(trackId==='marketing'?marketingChapters[n-1]:null);
      if(!chapter)continue;
      const isCode=technical&&'lab' in chapter&&['code','dom_task','sql_query'].includes(chapter.lab.kind);
      const verified=m(report.grade).passed===true;
      if(isCode&&!verified)continue;
      if(['rollback','revision','review','crisis'].includes(String(report.outcome??report.branch))){
        practice.add(chapter.title);
        if(!verified)continue;
      }
      const key=trackId+':'+n;
      const old=unique.get(key);
      if(!old||verified)unique.set(key,{chapter:chapter.title,topic:technical?.title??'Маркетинг',skills:'skills' in chapter?chapter.skills:(cafeSkills[n-1]??[]),verified});
    }
  }
  const skills=new Set([...unique.values()].flatMap(r=>r.skills));
  const verified=[...unique.values()].filter(r=>r.verified).length;
  return {rank:rankOf(skills.size,completedTracks.size,verified),skills:[...skills].sort((a,b)=>a.localeCompare(b,'ru')),completed:completedTracks.size,verified,
    evidence:[...unique.values()],practice:[...practice]};
}

export default function LearningEvidence({worlds}:{worlds:unknown[]}) {
  const results=summarizeEvidence(worlds);
  return <section className="panel">
    <h2>Учебные навыки</h2>
    <p>Ранг: <strong>{results.rank}</strong>. Это оценка внутри тренажёра, не квалификация и не гарантия трудоустройства.</p>
    <p>Навыков применено: {results.skills.length}. Практических работ проверено: {results.verified}. Кампаний завершено: {results.completed}.</p>
    {!results.evidence.length?<p>После подтверждённого игрового задания здесь появится разбор того, какие навыки ты применил.</p>:<>
      <details><summary>Посмотреть навыки</summary><ul>{results.skills.map(s=><li key={s}>{s}</li>)}</ul></details>
      <details><summary>Подтверждённые эпизоды</summary><ul>{results.evidence.map(e=><li key={e.topic+e.chapter}>{e.topic}: {e.chapter}{e.verified?' · проверка кода':''}</li>)}</ul></details>
    </>}
    {results.practice.length>0&&<><h3>Что повторить</h3><ul>{results.practice.map(s=><li key={s}>{s}</li>)}</ul><p>Открой разбор прошлых ходов или попробуй другой путь в новом игровом мире.</p></>}
  </section>;
}
