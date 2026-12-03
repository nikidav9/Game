import { createHash } from 'node:crypto';

export const PUBLISHED_WORLD_ENGINE_VERSION = 1;
export const PUBLISHED_HISTORY_LIMIT = 40;
const MAX_GRAPH_BYTES = 14_000;
const MAX_ELEMENTS = 200;
const RESOURCE_RULES=Object.freeze({
  budget:{delta:50_000,ceiling:1_000_000,initial:50_000,title:'Бюджет'},
  trust:{delta:100,ceiling:100,initial:70,title:'Доверие'},
  reputation:{delta:100,ceiling:100,initial:40,title:'Репутация'},
});
const resourceNames=Object.keys(RESOURCE_RULES);
const effectFormat=new Intl.NumberFormat('ru-RU',{signDisplay:'always'});

const own = (value, key) => Object.hasOwn(value, key);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
const only = (value, keys) => plain(value) && Object.keys(value).every(key => keys.includes(key));
const bounded = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const slugFormat = /^[a-z0-9][a-z0-9-]{1,63}$/;
const id = value => typeof value === 'string' && identifier.test(value);
const array = value => Array.isArray(value) && value.length <= MAX_ELEMENTS;
const graphError = message => new RangeError(message);
const checkIds = value => array(value) && value.every(id) && new Set(value).size === value.length;
const hash = graph => createHash('sha256').update(JSON.stringify(graph), 'utf8').digest('hex');

function freezeGraph(graph) {
  for (const node of graph.nodes) {
    Object.freeze(node.next);
    Object.freeze(node.skills);
    if (own(node,'effects')) Object.freeze(node.effects);
    Object.freeze(node);
  }
  for (const skill of graph.skills) {
    Object.freeze(skill.requires);
    Object.freeze(skill);
  }
  Object.freeze(graph.nodes);
  Object.freeze(graph.skills);
  return Object.freeze(graph);
}

/**
 * Defense in depth for the persisted admin graph, not a second publishing workflow.
 * All permitted content is plain text plus IDs and flags. No expressions are interpreted.
 */
function snapshotPublishedGraph(graph) {
  if (!only(graph, ['entry','nodes','skills']) || !id(graph.entry) || !array(graph.nodes) ||
      !graph.nodes.length || !array(graph.skills)) throw graphError('Некорректная структура кампании.');
  const nodes = [];
  const skills = [];
  const nodeById = new Map();
  const skillById = new Map();
  for (const raw of graph.nodes) {
    if (!only(raw,['id','title','body','terminal','next','skills','effects']) || !id(raw.id) || !bounded(raw.title,160) ||
        own(raw,'body') && (typeof raw.body !== 'string' || raw.body.length > 5000) ||
        own(raw,'terminal') && typeof raw.terminal !== 'boolean' ||
        own(raw,'next') && !checkIds(raw.next) || own(raw,'skills') && !checkIds(raw.skills) ||
        nodeById.has(raw.id)) throw graphError('Некорректный узел кампании.');
    const node = {id:raw.id,title:raw.title,body:raw.body??'',terminal:raw.terminal??false,
      next:[...(raw.next??[])],skills:[...(raw.skills??[])]};
    if (own(raw,'effects')) {
      if (!only(raw.effects,resourceNames)||Object.entries(raw.effects).some(([name,delta])=>
        !Number.isSafeInteger(delta)||Math.abs(delta)>RESOURCE_RULES[name].delta)) {
        throw graphError('Эффекты узла должны быть целыми, в допустимом диапазоне и только для бюджета, доверия и репутации.');
      }
      node.effects=Object.fromEntries(resourceNames.filter(name=>own(raw.effects,name)).map(name=>[name,raw.effects[name]]));
    }
    if (node.terminal && node.next.length) throw graphError('У финального узла есть исходящие переходы.');
    nodeById.set(node.id,node);
    nodes.push(node);
  }
  for (const raw of graph.skills) {
    if (!only(raw,['id','title','requires']) || !id(raw.id) || !bounded(raw.title,160) ||
        own(raw,'requires') && !checkIds(raw.requires) || skillById.has(raw.id)) {
      throw graphError('Некорректный навык кампании.');
    }
    const skill = {id:raw.id,title:raw.title,requires:[...(raw.requires??[])]};
    skillById.set(skill.id,skill);
    skills.push(skill);
  }
  if (Buffer.byteLength(JSON.stringify(graph),'utf8') > MAX_GRAPH_BYTES) throw graphError('Кампания слишком большая.');
  if (!nodeById.has(graph.entry)) throw graphError('Начало кампании не найдено.');
  const reverse = new Map(nodes.map(node=>[node.id,[]]));
  const terminal = [];
  for (const node of nodes) {
    if (node.terminal) terminal.push(node.id);
    for (const to of node.next) {
      if (!nodeById.has(to)) throw graphError('Найден переход к неизвестному узлу.');
      reverse.get(to).push(node.id);
    }
    for (const skill of node.skills) if (!skillById.has(skill)) throw graphError('Найден неизвестный навык.');
  }
  const visit = (roots, edges) => {
    const seen = new Set(), work = [...roots];
    while (work.length) {
      const current = work.pop();
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of edges(current)) work.push(next);
    }
    return seen;
  };
  if (!terminal.length || visit([graph.entry],node=>nodeById.get(node).next).size !== nodes.length ||
      visit(terminal,node=>reverse.get(node)).size !== nodes.length) {
    throw graphError('Из каждой главы должен быть доступен финал; недостижимые главы запрещены.');
  }
  // DFS color check mirrors admin prerequisites: story cycles are legal, skill cycles are not.
  const visiting = new Set(), checked = new Set();
  const prerequisites = skillId => {
    if (checked.has(skillId)) return;
    if (visiting.has(skillId)) throw graphError('Циклическая зависимость навыков недопустима.');
    if (!skillById.has(skillId)) throw graphError('Найден неизвестный обязательный навык.');
    visiting.add(skillId);
    for (const prerequisite of skillById.get(skillId).requires) prerequisites(prerequisite);
    visiting.delete(skillId);
    checked.add(skillId);
  };
  for (const skill of skills) prerequisites(skill.id);
  return freezeGraph({entry:graph.entry,nodes,skills});
}

const mapNodes = graph => new Map(graph.nodes.map(node=>[node.id,node]));
const mapSkills = graph => new Map(graph.skills.map(skill=>[skill.id,skill]));

function describeEpisode(node, nodes, skills) {
  return {
    id:node.id,title:node.title,terminal:node.terminal,npc:'Наставник',brief:null,
    lesson:node.body,
    skills:node.skills.map(skillId=>skills.get(skillId).title),
    lab:{kind:'decision',prompt:node.terminal ? 'Это финал текущей ветки.' : 'Выберите следующее действие.'},
    choices:node.next.map(nextId=>({id:nextId,label:nodes.get(nextId).title,explanation:null})),
  };
}

function applyResources(prior, effects) {
  const values={}, changes={};
  for (const name of resourceNames) {
    const rule=RESOURCE_RULES[name];
    const current=Number.isSafeInteger(prior?.[name])?
      Math.min(rule.ceiling,Math.max(0,prior[name])):rule.initial;
    const updated=Math.min(rule.ceiling,Math.max(0,current+(effects?.[name]??0)));
    values[name]=updated;
    if (updated!==current) changes[name]=updated-current;
  }
  return {values,changes};
}

export function initialPublishedWorld({revisionId,slug,title,revision,graph} = {}) {
  if (typeof revisionId !== 'string' || !uuid.test(revisionId) || typeof slug !== 'string' ||
      !slugFormat.test(slug) || !bounded(title,160) || !Number.isSafeInteger(revision) || revision < 1) {
    throw graphError('Нужно указать конкретную редакцию опубликованной кампании.');
  }
  const graphSnapshot = snapshotPublishedGraph(graph);
  const nodes = mapNodes(graphSnapshot), skills = mapSkills(graphSnapshot);
  const entry = nodes.get(graphSnapshot.entry);
  const {values,changes:initialResourceEffects}=applyResources(null,entry.effects);
  return {
    engineVersion:PUBLISHED_WORLD_ENGINE_VERSION,trackId:'authored',revisionId,slug,title:title.trim(),revision,
    graphSnapshot,graphHash:hash(graphSnapshot),period:0,chapter:1,currentNode:entry.id,
    episode:describeEpisode(entry,nodes,skills),status:entry.terminal?'complete':'active',
    ending:entry.terminal?entry.id:null,
    metrics:{visitedNodes:1,learnedSkills:0,decisions:0,xp:0,...values},initialResourceEffects,
    visited:[entry.id],pendingSkills:[],skillEvidence:[],history:[],report:null,
  };
}

function checkActiveState(state) {
  if (!plain(state) || state.trackId !== 'authored' || state.engineVersion !== PUBLISHED_WORLD_ENGINE_VERSION ||
      state.status !== 'active' || !id(state.currentNode) || !Number.isSafeInteger(state.period) ||
      state.period < 0 || state.period >= Number.MAX_SAFE_INTEGER-1 || state.chapter !== state.period+1 ||
      !plain(state.graphSnapshot) || !Array.isArray(state.graphSnapshot.nodes) || !Array.isArray(state.graphSnapshot.skills) ||
      typeof state.graphHash !== 'string' || hash(state.graphSnapshot) !== state.graphHash) {
    throw graphError('Ход недоступен: редакция или состояние кампании не совпадает.');
  }
}

function collectEvidence(state, source, target, skills, period) {
  const skillEvidence = [...state.skillEvidence];
  const proven = new Set(skillEvidence.map(e=>e.id));
  const pending = new Map(state.pendingSkills.map(e=>[e.id,e]));
  for (const node of [source,target]) {
    for (const skillId of node.skills) {
      if (!pending.has(skillId) && !proven.has(skillId)) pending.set(skillId,{id:skillId,nodeId:node.id,observedAt:period});
    }
  }
  const newSkills = [];
  // A later prerequisite can confirm earlier observed evidence. No repeat XP for cycling.
  for (let changed=true; changed;) {
    changed = false;
    for (const [skillId,evidence] of pending) {
      const skill = skills.get(skillId);
      if (skill.requires.every(required=>proven.has(required))) {
        const unlocked = {...evidence,title:skill.title,period};
        skillEvidence.push(unlocked);
        newSkills.push(unlocked);
        proven.add(skillId);
        pending.delete(skillId);
        changed = true;
      }
    }
  }
  return {skillEvidence,pendingSkills:[...pending.values()],newSkills};
}

export function advancePublishedWorld(state, decision) {
  checkActiveState(state);
  if (!only(decision,['optionId']) || !id(decision.optionId)) throw graphError('Выберите действие в текущей главе.');
  const graphSnapshot = state.graphSnapshot;
  const nodes = mapNodes(graphSnapshot), skills = mapSkills(graphSnapshot);
  const source = nodes.get(state.currentNode);
  if (!source || source.terminal || !source.next.includes(decision.optionId)) {
    throw graphError('Из текущей главы этот переход недоступен.');
  }
  const target = nodes.get(decision.optionId);
  const period = state.period+1;
  const repeat = state.visited.includes(target.id);
  const visited = repeat?state.visited:[...state.visited,target.id];
  const {skillEvidence,pendingSkills,newSkills} = collectEvidence(state,source,target,skills,period);
  const {values,changes:resourceEffects}=applyResources(state.metrics,repeat?null:target.effects);
  const metrics = {
    visitedNodes:visited.length,learnedSkills:skillEvidence.length,decisions:period,
    xp:20*(visited.length-1)+40*skillEvidence.length,...values,
  };
  const outcome = target.terminal?'success':repeat?'recovery':'developing';
  const outcomeFeedback = target.terminal?'Вы завершили эту ветку опубликованной кампании.' :
    repeat?'Вы вернулись к уже знакомой главе. Пройденное не потеряно.' : 'Открыта новая сюжетная глава.';
  const consequences=Object.entries(resourceEffects).map(([name,value])=>
    RESOURCE_RULES[name].title+': '+effectFormat.format(value)+(name==='budget'?' ₽':''));
  const feedback=consequences.length?outcomeFeedback+' '+consequences.join('; ')+'.':outcomeFeedback;
  const report = {period,chapter:source.id,choice:target.id,fromNode:source.id,toNode:target.id,
    fromTitle:source.title,toTitle:target.title,outcome,feedback,metrics,newSkills,resourceEffects};
  return {
    ...state,period,chapter:period+1,currentNode:target.id,episode:describeEpisode(target,nodes,skills),
    status:target.terminal?'complete':'active',ending:target.terminal?target.id:null,
    metrics,visited,pendingSkills,skillEvidence,history:[report,...state.history].slice(0,PUBLISHED_HISTORY_LIMIT),report,
  };
}

/** Only the visible episode, choices, and earned evidence may leave the server. */
export function publicPublishedWorld(state) {
  const {
    engineVersion,trackId,revisionId,slug,title,revision,period,chapter,currentNode,
    episode,status,ending,metrics,history,report,skillEvidence,initialResourceEffects,
  } = state;
  return {engineVersion,trackId,revisionId,slug,title,revision,period,chapter,currentNode,
    episode,status,ending,metrics:{...metrics,...applyResources(metrics,null).values},history,report,skillEvidence,
    initialResourceEffects:initialResourceEffects??{}};
}

/** Persist progress and its revision digest; the immutable graph stays in the revision record. */
export function persistPublishedWorld(state) {
  const { graphSnapshot: _graph, ...progress } = state;
  return progress;
}

/** Reattach a separately persisted, immutable revision before accepting another turn. */
export function rehydratePublishedWorld(state, graph) {
  if (!plain(state) || state.trackId !== 'authored' || state.engineVersion !== PUBLISHED_WORLD_ENGINE_VERSION ||
      !uuid.test(state.revisionId??'') || typeof state.graphHash !== 'string') {
    throw graphError('Сохранённая редакция кампании не найдена.');
  }
  const graphSnapshot = snapshotPublishedGraph(graph);
  if (hash(graphSnapshot) !== state.graphHash) throw graphError('Граф сохранённой редакции изменился.');
  return {...state,graphSnapshot};
}
