const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const context=encoder.encode('SkillTools local world copy/v1');
const MAX_TEXT=1500;
const allowedMetrics=new Set(['budget','trust','visitors','profit','reputation','users','defects','latencyMs',
  'mobileCheckout','desktopCheckout','confidence','revenue','contribution','availability','uptime','p95',
  'orders','liquidity','research','conversion','retention','coverage','risk','timeMs','cash','score']);
const isRecord=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const safe= (x,fallback,max)=>typeof x==='string'&&x.trim()?x.trim().replace(/[\u0000-\u001f\u007f]+/g,' ').slice(0,max):fallback;
function numeric(x){return typeof x==='number'&&Number.isFinite(x)?x:undefined}
export function localWorldSummary(world){
  if(!world||!isRecord(world.state))throw new TypeError('Игровой мир недоступен.');
  const state=world.state;
  const toShow=isRecord(state.metrics)?state.metrics:state;
  const metrics={};
  for(const [name,value] of Object.entries(toShow))if(allowedMetrics.has(name)&&numeric(value)!==undefined&&Object.keys(metrics).length<10)metrics[name]=value;
  return {title:safe(state.title,'Учебный мир',90),chapter:numeric(state.chapter)??1,
    period:numeric(state.period??state.week)??0,version:numeric(world.version)??0,metrics,note:'',
    savedAt:new Date().toISOString()};
}
async function derive(phrase,salt){
  if(typeof phrase!=='string'||phrase.length<12||phrase.length>256)throw new TypeError('Кодовая фраза должна содержать от 12 до 256 символов.');
  const bridge=await crypto.subtle.importKey('raw',encoder.encode(phrase),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},bridge,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function verify(record){
  if(record?.v!==1||!(record.salt instanceof Uint8Array)||record.salt.length!==16||
    !(record.iv instanceof Uint8Array)||record.iv.length!==12||!(record.data instanceof ArrayBuffer)||record.data.byteLength>22000)
    throw new TypeError('Локальная копия повреждена.');
}
export async function sealWorldPack(snapshot,key,salt){
  const cleaned={...snapshot,note:typeof snapshot.note==='string'?snapshot.note.slice(0,MAX_TEXT):''};
  const text=encoder.encode(JSON.stringify(cleaned));
  if(text.byteLength>20000)throw new TypeError('Локальная копия слишком большая.');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context},key,text);
  return {v:1,salt,iv,data};
}
export async function createWorldPack(world,phrase){
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const key=await derive(phrase,salt);
  return sealWorldPack(localWorldSummary(world),key,salt);
}
export async function openWorldPack(record,phrase){
  verify(record);
  const key=await derive(phrase,record.salt);
  try{
    const decoded=JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:context},key,record.data)));
    if(!isRecord(decoded)||typeof decoded.title!=='string'||!isRecord(decoded.metrics)||typeof decoded.note!=='string')throw new Error();
    return {snapshot:decoded,key};
  }catch{throw new Error('Не удалось открыть: проверь кодовую фразу и локальную копию.')}
}
