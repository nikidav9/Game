import {useEffect,useState} from 'react';

// These fixtures are intentionally public, hand-written, and unrelated to any
// account campaign, staff revision, subscription, or server answer bank.
const lessons = {
  cafe: {
    title:'Кофейня: охваты или гости?',
    brief:'У учебной точки есть 55 свободных мест на неделю. Гость приносит 245 ₽ валового вклада. Сравни две рекламные стратегии по тому, сколько денег останется после рекламы.',
    choices:[
      {id:'nearby',title:'Комбо для жителей района · 2 800 ₽'},
      {id:'wide',title:'Широкая реклама на весь город · 5 400 ₽'},
    ],
  },
  school:{
    title:'Онлайн-школа: где покупать заявки?',
    brief:'Новому потоку нужно 12 учеников. С каждой оплаты после затрат на обучение остаётся 2 700 ₽. Ниже два учебных источника. Сравни не только цену заявки, но и фактическую оплату.',
    choices:[
      {id:'query',title:'Объявление по запросам о профессии · 9 000 ₽'},
      {id:'contest',title:'Розыгрыш среди всех посетителей · 7 200 ₽'},
    ],
  },
} as const;
type LessonId=keyof typeof lessons;
type Report={top:string;lines:string[];hint:string};
type Draft={lesson:LessonId;choice:string;notes:string};
const EMPTY:Draft={lesson:'cafe',choice:'nearby',notes:''};
const DB='skilltools-public-practice-v1';
const STORE='guest';
const KEY='draft';
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0});
const money=(value:number)=>rub.format(value);
const plural=new Intl.PluralRules('ru');
const noun=(value:number,forms:readonly[string,string,string])=> forms[plural.select(value)==='one'?0:plural.select(value)==='few'?1:2];
function calculate(lesson:LessonId,choice:string):Report{
  if(lesson==='cafe') {
    const n=choice==='nearby' ? {spend:2800,impressions:4200,clickRate:.033,visitRate:.24}
      : {spend:5400,impressions:13000,clickRate:.014,visitRate:.062};
    const clicks=Math.round(n.impressions*n.clickRate);
    const guests=Math.min(55,Math.round(clicks*n.visitRate));
    const gross=guests*245;
    const profit=gross-n.spend;
    return {
      top:`${guests} ${noun(guests,['гость','гостя','гостей'])}, вклад после рекламы: ${money(profit)}`,
      lines:[`${n.impressions.toLocaleString('ru-RU')} показов → ${clicks} переходов → ${guests} визитов.`,
        `Валовой вклад ${money(gross)} − реклама ${money(n.spend)} = ${money(profit)}.`],
      hint:profit>0?'Меньший охват окупился, потому что посетителям было проще зайти в кофейню.':'Охват вырос, но людям из широкого сегмента было сложнее приехать. Сравни полученный вклад со вторым вариантом.',
    };
  }
  const n=choice==='query'?{spend:9000,leads:42,qualified:24,conversion:.50}
    :{spend:7200,leads:96,qualified:10,conversion:.30};
  const payments=Math.min(12,Math.round(n.qualified*n.conversion));
  const profit=payments*2700-n.spend;
  return {
    top:`${payments} ${noun(payments,['оплата','оплаты','оплат'])}, вклад после рекламы: ${money(profit)}`,
    lines:[`${n.leads} заявок по ${money(Math.round(n.spend/n.leads))} → ${n.qualified} целевых → ${payments} ${noun(payments,['оплата','оплаты','оплат'])}.`,
      `Цена занятого места: ${money(n.spend/payments)}. Осталось мест: ${12-payments}.`],
    hint:payments>=12?'Дорогая заявка может приносить более дешёвую оплату. Поток заполнен без рекламы сверх вместимости.':
      'Заявки дешёвые, но нецелевые. Сравни стоимость фактической оплаты и число оставшихся мест со вторым вариантом.',
  };
}
const sanitize=(value:unknown):Draft=>{
  if(!value||typeof value!=='object')return EMPTY;
  const draft=value as Partial<Draft>;
  const lesson=draft.lesson==='school'?'school':'cafe';
  const choice=lessons[lesson].choices.find(item=>item.id===draft.choice)?.id??lessons[lesson].choices[0].id;
  return {lesson,choice,notes:typeof draft.notes==='string'?draft.notes.slice(0,2000):''};
};
function openDraftDb():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    if(!('indexedDB' in window)){reject(new Error('IndexedDB недоступна'));return;}
    const r=window.indexedDB.open(DB,1);
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE)};
    r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result)};
    r.onerror=()=>reject(r.error);
    r.onblocked=()=>reject(new Error('Хранилище занято'));
  });
}
async function loadDraft():Promise<Draft>{
  const db=await openDraftDb();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readonly');
    const req=tx.objectStore(STORE).get(KEY);
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(sanitize(req.result));
    tx.onabort=()=>reject(tx.error);
  });}finally{db.close()}
}
async function updateDraft(draft:Draft|null):Promise<void>{
  const db=await openDraftDb();
  try{await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite');
    const store=tx.objectStore(STORE);
    if(draft)store.put(sanitize(draft),KEY);else store.delete(KEY);
    tx.oncomplete=()=>resolve();
    tx.onerror=()=>reject(tx.error);
    tx.onabort=()=>reject(tx.error);
  });}finally{db.close()}
}

export default function OfflinePractice(){
  const [draft,setDraft]=useState<Draft>(EMPTY);
  const [result,setResult]=useState<Report|null>(null);
  const [status,setStatus]=useState('');
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [online,setOnline]=useState(()=>navigator.onLine);
  useEffect(()=>{
    let live=true;
    function connection(){setOnline(navigator.onLine)}
    window.addEventListener('online',connection);
    window.addEventListener('offline',connection);
    void loadDraft().then(data=>{if(live)setDraft(data)}).catch(()=>{if(live)setStatus('Локальные записи недоступны. Тренироваться всё равно можно.');}).finally(()=>{if(live)setReady(true)});
    return()=>{live=false;window.removeEventListener('online',connection);window.removeEventListener('offline',connection)};
  },[]);
  const exercise=lessons[draft.lesson];
  function selectLesson(lesson:LessonId){
    setDraft(old=>({...old,lesson,choice:lessons[lesson].choices[0].id}));
    setResult(null);
    setStatus('');
  }
  async function save(clear=false){
    setBusy(true);
    setStatus('');
    try{
      await updateDraft(clear?null:draft);
      if(clear){setDraft(EMPTY);setResult(null)}
      setStatus(clear?'Черновик удалён.':'Черновик сохранён на этом устройстве.');
    }catch{setStatus('Не получилось сохранить черновик. Проверь настройки хранилища браузера.')}
    finally{setBusy(false)}
  }
  return <section className="panel" id="offline-practice" aria-labelledby="public-practice-title">
    <p className="eyebrow">Практика без аккаунта · {online?'Работает и офлайн':'Сейчас офлайн'}</p>
    <h2 id="public-practice-title">Офлайн-тренировка</h2>
    <p>Открытые примеры и расчёты работают без подключения после первого открытия сайта. Они не входят в кампанию аккаунта и не изменяют её прогресс.</p>
    <label htmlFor="offline-practice-lesson">Учебный пример</label>{' '}
    <select id="offline-practice-lesson" value={draft.lesson} disabled={!ready||busy}
      onChange={event=>selectLesson(event.currentTarget.value==='school'?'school':'cafe')}>
      <option value="cafe">{lessons.cafe.title}</option><option value="school">{lessons.school.title}</option>
    </select>
    <p>{exercise.brief}</p>
    <fieldset disabled={!ready||busy}><legend>Что ты выберешь?</legend>
      {exercise.choices.map(option=><p key={option.id}><label><input
        type="radio" name="offline-practice-choice" value={option.id}
        checked={draft.choice===option.id} onChange={()=>{setDraft(old=>({...old,choice:option.id}));setResult(null);setStatus('')}}
      />{' '}{option.title}</label></p>)}
    </fieldset>
    <button className="gold-button" type="button" disabled={!ready||busy} onClick={()=>setResult(calculate(draft.lesson,draft.choice))}>Рассчитать вариант</button>
    {result&&<div className="feedback" aria-live="polite">
      <strong>{result.top}</strong>
      {result.lines.map(line=><p key={line}>{line}</p>)}
      <p>{result.hint}</p>
    </div>}
    <div style={{marginTop:'1rem'}}>
      <label htmlFor="offline-practice-notes">Мои записи</label>
      <p id="offline-practice-notes-hint">Записи доступны только в этом браузере, включая другим людям с доступом к нему. Не вводи пароли или личные данные.</p>
      <textarea id="offline-practice-notes" aria-describedby="offline-practice-notes-hint" maxLength={2000}
        placeholder="Запиши гипотезу или сравни расчёты" rows={3}
        style={{display:'block',width:'100%',maxWidth:'100%',boxSizing:'border-box'}} disabled={!ready||busy}
        value={draft.notes} onChange={event=>{const notes=event.currentTarget.value;setDraft(old=>({...old,notes}));setStatus('')}}/>
      <p>
        <button type="button" className="secondary-button" disabled={!ready||busy} onClick={()=>void save()}>Сохранить черновик</button>{' '}
        <button type="button" className="secondary-button" disabled={!ready||busy} onClick={()=>void save(true)}>Удалить черновик</button>
      </p>
      {status&&<p role="status">{status}</p>}
    </div>
  </section>;
}
