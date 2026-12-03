import { createHash } from 'node:crypto';

export const PUBLISHED_WORLD_ENGINE_VERSION = 1;
export const PUBLISHED_HISTORY_LIMIT = 40;
const MAX_GRAPH_BYTES = 14_000;
const MAX_ELEMENTS = 200;
const ITEM_LIMIT = 10_000;
const MAX_ITEM_CHANGE = 1000;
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
// PostgreSQL text/JSONB accepts normal multiline Unicode but not NUL or a
// malformed surrogate. Keep the editor validator and runtime in agreement.
export const isAuthoredText = (value,max) => typeof value==='string' && value.length<=max &&
  !value.includes('\0') && value.isWellFormed();
const bounded = (value, max) => isAuthoredText(value,max) && value.trim().length>0;
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const slugFormat = /^[a-z0-9][a-z0-9-]{1,63}$/;
const id = value => typeof value === 'string' && identifier.test(value);
const array = value => Array.isArray(value) && value.length <= MAX_ELEMENTS;
const graphError = message => new RangeError(message);
const checkIds = value => array(value) && value.every(id) && new Set(value).size === value.length;
const hash = graph => createHash('sha256').update(JSON.stringify(graph), 'utf8').digest('hex');

/** Shared editor/runtime rules for declarative inventory gates. */
export function validatePublishedRequirements({entry,nodes,items=[]}) {
  if (!nodes.some(node=>own(node,'requirements'))) return [];
  const nodeById=new Map(nodes.map(node=>[node.id,node]));
  const itemById=new Map(items.map(item=>[item.id,item]));
  const gates=new Map();
  const issues=[];
  for (const node of nodes) {
    if (!own(node,'requirements')) continue;
    if(!plain(node.requirements)||Object.keys(node.requirements).length>MAX_ELEMENTS) {
      issues.push('Условия узла '+node.id+' должны быть объектом с идентификаторами переходов.');
      continue;
    }
    const outgoing=new Set(node.next??[]);
    const required=new Map();
    for(const [to,rule] of Object.entries(node.requirements)) {
      if(!id(to)||!outgoing.has(to)||!nodeById.has(to)) {
        issues.push('Условие узла '+node.id+' ссылается на несуществующий исходящий переход.');
      } else if(!only(rule,['itemId','min'])||!id(rule.itemId)||!itemById.has(rule.itemId)) {
        issues.push('Условие перехода '+node.id+' → '+to+' должно ссылаться на объявленный предмет.');
      } else if(!Number.isSafeInteger(rule.min)||rule.min<1||rule.min>ITEM_LIMIT) {
        issues.push('Минимум для перехода '+node.id+' → '+to+' должен быть целым числом от 1 до 10000.');
      } else {
        required.set(to,rule);
      }
    }
    gates.set(node.id,required);
  }
  if(issues.length) return issues;
  if(![...gates.values()].some(outgoing=>outgoing.size)) return [];

  const reverse=new Map(nodes.map(node=>[node.id,[]]));
  const freeReverse=new Map(nodes.map(node=>[node.id,[]]));
  for(const node of nodes) for(const to of node.next??[]) {
    if(!nodeById.has(to)) continue;
    reverse.get(to).push(node.id);
    if(!gates.get(node.id)?.has(to)) freeReverse.get(to).push(node.id);
  }
  const visit=(roots,edges)=>{
    const seen=new Set(),pending=[...roots];
    while(pending.length) {
      const current=pending.pop();
      if(seen.has(current)||!nodeById.has(current))continue;
      seen.add(current);
      for(const to of edges(current)) pending.push(to);
    }
    return seen;
  };
  const guaranteed=visit(nodes.filter(node=>node.terminal).map(node=>node.id),node=>freeReverse.get(node));
  for (const node of nodes) {
    if (!node.terminal&&!guaranteed.has(node.id))
      issues.push('Из узла '+node.id+' нужен путь до финала без условий на предметы.');
  }

  // This is an upper bound, not a promise that a gate can be opened on every
  // playthrough. Ignore losses and all other gates, count a reward at most
  // once, and do not count rewards that require the same edge to be crossed
  // first (or lie on nodes from which the source cannot be reached).
  for(const [from,required] of gates) for(const [to,{itemId,min}] of required) {
    const initialEffects=nodeById.get(entry)?.itemEffects;
    const openingDelta=plain(initialEffects)&&own(initialEffects,itemId)&&Number.isSafeInteger(initialEffects[itemId])?initialEffects[itemId]:0;
    let upper=Math.max(0,Math.min(ITEM_LIMIT,itemById.get(itemId).initial+openingDelta));
    if(upper>=min)continue;
    const reachable=visit([entry],node=>(nodeById.get(node).next??[]).filter(next=>node!==from||next!==to));
    const canReturn=visit([from],node=>reverse.get(node).filter(previous=>previous!==from||node!==to));
    for(const nodeId of reachable) {
      if(nodeId===entry||!canReturn.has(nodeId)) continue;
      const effects=nodeById.get(nodeId).itemEffects;
      const delta=plain(effects)&&own(effects,itemId)?effects[itemId]:0;
      if(Number.isSafeInteger(delta)&&delta>0)upper=Math.min(ITEM_LIMIT,upper+delta);
      if(upper>=min)break;
    }
    if(upper<min)issues.push('Для перехода '+from+' → '+to+' нельзя собрать нужное количество предметов до первого прохода.');
  }
  return issues;
}

function freezeGraph(graph) {
  for (const node of graph.nodes) {
    Object.freeze(node.next);
    Object.freeze(node.skills);
    if (own(node,'effects')) Object.freeze(node.effects);
    if (own(node,'itemEffects')) Object.freeze(node.itemEffects);
    if (own(node,'requirements')) {
      Object.values(node.requirements).forEach(Object.freeze);
      Object.freeze(node.requirements);
    }
    Object.freeze(node);
  }
  for (const skill of graph.skills) {
    Object.freeze(skill.requires);
    Object.freeze(skill);
  }
  Object.freeze(graph.nodes);
  Object.freeze(graph.skills);
  for (const field of ['npcs','items']) {
    if (own(graph,field)) {
      graph[field].forEach(Object.freeze);
      Object.freeze(graph[field]);
    }
  }
  return Object.freeze(graph);
}

/**
 * Defense in depth for the persisted admin graph, not a second publishing workflow.
 * All permitted content is plain text plus IDs and flags. No expressions are interpreted.
 */
function snapshotPublishedGraph(graph) {
  if (!only(graph, ['entry','nodes','skills','npcs','items']) || !id(graph.entry) || !array(graph.nodes) ||
      !graph.nodes.length || !array(graph.skills)) throw graphError('Некорректная структура кампании.');
  const nodes = [];
  const skills = [];
  const nodeById = new Map();
  const skillById = new Map();
  const npcs = [], items = [];
  const npcIds = new Set(), itemIds = new Set();
  if (own(graph,'npcs')) {
    if (!array(graph.npcs)) throw graphError('Некорректный список персонажей кампании.');
    for (const raw of graph.npcs) {
      if (!only(raw,['id','name','role']) || !id(raw.id) || !bounded(raw.name,160) || npcIds.has(raw.id) ||
          own(raw,'role')&&!bounded(raw.role,160)) throw graphError('Некорректный или повторяющийся персонаж кампании.');
      const npc={id:raw.id,name:raw.name};
      if (own(raw,'role')) npc.role=raw.role;
      npcIds.add(npc.id);npcs.push(npc);
    }
  }
  if (own(graph,'items')) {
    if (!array(graph.items)) throw graphError('Некорректный список предметов кампании.');
    for (const raw of graph.items) {
      if (!only(raw,['id','title','initial']) || !id(raw.id) || !bounded(raw.title,160) ||
          !Number.isSafeInteger(raw.initial) || raw.initial<0 || raw.initial>ITEM_LIMIT || itemIds.has(raw.id)) {
        throw graphError('Некорректный или повторяющийся предмет кампании.');
      }
      const item={id:raw.id,title:raw.title,initial:raw.initial};
      itemIds.add(item.id);items.push(item);
    }
  }
  for (const raw of graph.nodes) {
    if (!only(raw,['id','title','body','terminal','next','skills','effects','npcId','brief','chapterLabel','itemEffects','requirements']) || !id(raw.id) || !bounded(raw.title,160) ||
        own(raw,'body') && !isAuthoredText(raw.body,5000) ||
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
    if (own(raw,'npcId')) {
      if (!id(raw.npcId)||!npcIds.has(raw.npcId)) throw graphError('Узел ссылается на неизвестного персонажа.');
      node.npcId=raw.npcId;
    }
    if (own(raw,'brief')) {
      if (!isAuthoredText(raw.brief,1200)) throw graphError('Некорректное описание ситуации в узле.');
      node.brief=raw.brief;
    }
    if (own(raw,'chapterLabel')) {
      if (!bounded(raw.chapterLabel,120)) throw graphError('Некорректное название главы в узле.');
      node.chapterLabel=raw.chapterLabel;
    }
    if (own(raw,'itemEffects')) {
      const pairs=plain(raw.itemEffects)?Object.entries(raw.itemEffects):null;
      if (!pairs || pairs.length>MAX_ELEMENTS || pairs.some(([name,delta])=>
        !itemIds.has(name) || !Number.isSafeInteger(delta) || Math.abs(delta)>MAX_ITEM_CHANGE)) {
        throw graphError('Эффект предмета должен ссылаться на объявленный предмет и быть целым числом от −1000 до 1000.');
      }
      node.itemEffects=Object.fromEntries(items.filter(item=>own(raw.itemEffects,item.id)).map(item=>[item.id,raw.itemEffects[item.id]]));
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
  const requirementIssues=validatePublishedRequirements({entry:graph.entry,nodes:graph.nodes,items});
  if(requirementIssues.length)throw graphError(requirementIssues[0]);
  for (const [index,raw] of graph.nodes.entries()) {
    if (!own(raw,'requirements')) continue;
    const node=nodes[index];
    node.requirements=Object.fromEntries(node.next.filter(to=>own(raw.requirements,to)).map(to=>{
      const {itemId,min}=raw.requirements[to];
      return [to,{itemId,min}];
    }));
  }
  const snapshot={entry:graph.entry,nodes,skills};
  // Keep old pins byte-for-byte identical when legacy graphs have no new declarations.
  if (own(graph,'npcs')) snapshot.npcs=npcs;
  if (own(graph,'items')) snapshot.items=items;
  return freezeGraph(snapshot);
}

const mapNodes = graph => new Map(graph.nodes.map(node=>[node.id,node]));
const mapSkills = graph => new Map(graph.skills.map(skill=>[skill.id,skill]));

function choiceRequirement(node,to,inventory) {
  const conditions=node.requirements;
  if(!conditions||!own(conditions,to))return null;
  const {itemId,min}=conditions[to];
  const row=Array.isArray(inventory)?inventory.find(item=>item.id===itemId):null;
  if(!row||!Number.isSafeInteger(row.count)||row.count<0||row.count>ITEM_LIMIT)
    throw graphError('Сохранённый инвентарь не совпадает с условием перехода.');
  return {itemId,title:row.title,min,count:row.count};
}

function describeEpisode(node, nodes, skills, graph, inventory) {
  const who=graph.npcs?.find(npc=>npc.id===node.npcId);
  return {
    id:node.id,title:node.title,terminal:node.terminal,npc:who?.name??'Наставник',npcRole:who?.role??null,
    brief:node.brief??null,chapterLabel:node.chapterLabel??null,
    lesson:node.body,
    skills:node.skills.map(skillId=>skills.get(skillId).title),
    lab:{kind:'decision',prompt:node.terminal ? 'Это финал текущей ветки.' : 'Выберите следующее действие.'},
    choices:node.next.map(nextId=>{
      const visible={id:nextId,label:nodes.get(nextId).title,explanation:null};
      const requirement=choiceRequirement(node,nextId,inventory);
      if(!requirement)return visible;
      return {...visible,locked:requirement.count<requirement.min,requirement,
        requirementText:'«'+requirement.title+'»: нужно '+requirement.min+', сейчас '+requirement.count+'.'};
    }),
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

function applyInventory(previous, catalog, effects) {
  const current=new Map();
  if (previous!==null) {
    // Older snapshots only lack this field if there was no declared item list.
    const expected=new Map(catalog.map(item=>[item.id,item.title]));
    const rows=previous??[];
    if (!Array.isArray(rows)||rows.length!==catalog.length)throw graphError('Сохранённый инвентарь не совпадает с редакцией.');
    for (const item of rows) {
      if (!only(item,['id','title','count'])||!expected.has(item.id)||expected.get(item.id)!==item.title||
          current.has(item.id)||!Number.isSafeInteger(item.count)||item.count<0||item.count>ITEM_LIMIT) {
        throw graphError('Сохранённый инвентарь не совпадает с редакцией.');
      }
      current.set(item.id,item.count);
    }
  }
  const changes=[];
  const inventory=catalog.map(({id,title,initial})=>{
    const before=current.get(id)??initial;
    const requested=effects&&own(effects,id)?effects[id]:0;
    const count=Math.max(0,Math.min(ITEM_LIMIT,before+requested));
    if (count!==before) changes.push({id,title,delta:count-before,count});
    return {id,title,count};
  });
  return {inventory,changes};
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
  const {inventory,changes:initialInventoryChanges}=applyInventory(null,graphSnapshot.items??[],entry.itemEffects);
  return {
    engineVersion:PUBLISHED_WORLD_ENGINE_VERSION,trackId:'authored',revisionId,slug,title:title.trim(),revision,
    graphSnapshot,graphHash:hash(graphSnapshot),period:0,chapter:1,currentNode:entry.id,
    episode:describeEpisode(entry,nodes,skills,graphSnapshot,inventory),status:entry.terminal?'complete':'active',
    ending:entry.terminal?entry.id:null,
    metrics:{visitedNodes:1,learnedSkills:0,decisions:0,xp:0,...values},initialResourceEffects,
    inventory,initialInventoryChanges,visited:[entry.id],pendingSkills:[],skillEvidence:[],history:[],report:null,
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
  const requirement=choiceRequirement(source,decision.optionId,state.inventory);
  if(requirement&&requirement.count<requirement.min)
    throw graphError('Этот переход закрыт: предметов «'+requirement.title+'» недостаточно.');
  const target = nodes.get(decision.optionId);
  const period = state.period+1;
  const repeat = state.visited.includes(target.id);
  const visited = repeat?state.visited:[...state.visited,target.id];
  const {skillEvidence,pendingSkills,newSkills} = collectEvidence(state,source,target,skills,period);
  const {values,changes:resourceEffects}=applyResources(state.metrics,repeat?null:target.effects);
  const {inventory,changes:inventoryChanges}=applyInventory(state.inventory??undefined,graphSnapshot.items??[],repeat?null:target.itemEffects);
  const metrics = {
    visitedNodes:visited.length,learnedSkills:skillEvidence.length,decisions:period,
    xp:20*(visited.length-1)+40*skillEvidence.length,...values,
  };
  const outcome = target.terminal?'success':repeat?'recovery':'developing';
  const outcomeFeedback = target.terminal?'Вы завершили эту ветку опубликованной кампании.' :
    repeat?'Вы вернулись к уже знакомой главе. Пройденное не потеряно.' : 'Открыта новая сюжетная глава.';
  const consequences=Object.entries(resourceEffects).map(([name,value])=>
    RESOURCE_RULES[name].title+': '+effectFormat.format(value)+(name==='budget'?' ₽':''));
  for (const change of inventoryChanges) consequences.push(change.title+': '+effectFormat.format(change.delta));
  const feedback=consequences.length?outcomeFeedback+' '+consequences.join('; ')+'.':outcomeFeedback;
  const report = {period,chapter:source.id,choice:target.id,fromNode:source.id,toNode:target.id,
    fromTitle:source.title,toTitle:target.title,outcome,feedback,metrics,newSkills,resourceEffects,inventoryChanges};
  return {
    ...state,period,chapter:period+1,currentNode:target.id,episode:describeEpisode(target,nodes,skills,graphSnapshot,inventory),
    status:target.terminal?'complete':'active',ending:target.terminal?target.id:null,
    metrics,inventory,visited,pendingSkills,skillEvidence,history:[report,...state.history].slice(0,PUBLISHED_HISTORY_LIMIT),report,
  };
}

/** Only the visible episode, choices, and earned evidence may leave the server. */
export function publicPublishedWorld(state) {
  const {
    engineVersion,trackId,revisionId,slug,title,revision,period,chapter,currentNode,
    episode,status,ending,metrics,history,report,skillEvidence,initialResourceEffects,inventory,initialInventoryChanges,
  } = state;
  return {engineVersion,trackId,revisionId,slug,title,revision,period,chapter,currentNode,
    episode:{npcRole:null,chapterLabel:null,...episode},status,ending,metrics:{...metrics,...applyResources(metrics,null).values},history,report,skillEvidence,
    initialResourceEffects:initialResourceEffects??{},inventory:inventory??[],initialInventoryChanges:initialInventoryChanges??[]};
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
  const {inventory}=applyInventory(state.inventory??undefined,graphSnapshot.items??[],null);
  return {...state,graphSnapshot,inventory};
}
