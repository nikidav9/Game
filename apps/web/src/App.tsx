import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Scene, { BrandMark, CatPortrait, HeroPortrait, WorldMap, type SceneTarget } from './Scene';
import { chapters, district, glossary, branchHints } from '../../../content/marketing.mjs';
import { professions, jobs } from '../../../content/catalog.mjs';

type Profile = { name: string; hair: string; hairColor: string; clothing: string; avatar: string; appearance: string; goal: string; level: string };
type Account = { id: string; email: string; name?: string; csrfToken?: string };
type Comparison = {offer:string;impressions:number;clicks:number;conversions:number;cr:number|null;cost:number};
type Report = { week: number; chapter: number; branch: string; title: string; feedback: string; visualChanges?: string | null; competitiveEvent?: string | null; decision?: Decision; metrics: { [key:string]:unknown; impressions?:number;clicks?:number;conversions?:number;spend?:number;revenue?:number;profit?:number;ctr?:number|null;cpc?:number|null;cpm?:number|null;cr?:number|null;cpa?:number|null;roas?:number|null;romi?:number|null;cac?:number|null;ltv?:number|null;returning?:number;operatingCosts?:number; comparison?: Comparison[]|null; metricsNote?:string; } };
type World = { id: string; version: number; profile?: Profile; state: {
  week: number; budget: number; trust: number; visitors: number; profit: number; xp: number;
  chapter: number; stage: number; status: string; history: Report[]; profile?: Profile; reputation?: number; cash?:number; adLimit?: number; forecast?: {totalProfit:number;badWeeks:number;risk:string;weeks:{week:number;visits:number;marketing:number;revenue:number;profit:number}[]} | null;
} };
type Screen = 'world' | 'tasks' | 'professions' | 'library' | 'profile' | 'skills' | 'projects' | 'achievements' | 'pro' | 'settings';
type Dialog = 'owner' | 'mentor' | 'district' | 'finances' | 'audience' | 'sign' | 'ads' | 'auth';
type Decision = { audience: string; channel: string; offer: string; budget: number; retention: string; strategy: string };
const nextDecision = {audience:'students',channel:'social',offer:'combo',budget:4500,retention:'none',strategy:'balanced'};
const avatarDefault = {name:'',hair:'Короткая',hairColor:'Каштановые',clothing:'Фиолетовый',avatar:'Путешественник',appearance:'Смуглая',goal:'Испытать профессию',level:'Начинающий'};
const nav: [Screen, string, string][] = [
  ['world','⌂','Мой мир'], ['tasks','⚔','Рабочие задачи'], ['professions','✦','Карта профессий'],
  ['projects','◇','Мои проекты'], ['skills','▥','Навыки'], ['achievements','♛','Достижения'], ['library','▤','Справочник']
];
const lessons = chapters.map(c=>({...c, note:c.subtitle, owner:c.brief, lesson:c.theory}));
const professionIcons: Record<string,string> = { marketing:'▥',python:'Py',javascript:'JS',sql:'SQL' };
const options = {
  audience:[['students','Студенты'],['office','Сотрудники офисов'],['neighbors','Жители района']],
  channel:[['social','Социальные сети'],['search','Поисковая реклама'],['local','Реклама рядом с кофейней'],['seo','SEO и карты']],
  offer:[['discount','Скидка на первый заказ'],['combo','Кофе + выпечка по одной цене'],['quality','Авторский кофе и сервис']],
  retention:[['none','Пока без программы'],['loyalty','Бонусная карта'],['personal','Персональные предложения']],
  strategy:[['balanced','Сбалансированная'],['growth','Больше охватов'],['profit','Фокус на прибыли'],['experiment','Проверка гипотезы'],['recover','Восстановление бюджета']]
};
const currencies = new Intl.NumberFormat('ru-RU', {style:'currency',currency:'RUB',maximumFractionDigits:0});
const money = (value: number | null | undefined) => value == null ? '—' : currencies.format(value);
const number = (value: number | null | undefined) => value == null ? '—' : new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(value);
const percent = (value: number | null | undefined) => value == null ? '—' : number(value * 100) + '%';
const controllerKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
let csrf = '';
class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
async function api<T>(path:string,method='GET',body?:unknown):Promise<T> {
  const headers: Record<string,string> = {'Accept':'application/json'};
  if (body !== undefined) headers['Content-Type']='application/json';
  if (csrf && method !== 'GET') headers['X-CSRF-Token']=csrf;
  const res = await fetch('/api/v1'+path,{method,headers,credentials:'same-origin',body: body===undefined ? undefined : JSON.stringify(body)});
  const payload = res.status === 204 ? {} : await res.json().catch(()=>({}));
  const token = res.headers.get('x-csrf-token') || payload.csrfToken;
  if (typeof token === 'string') csrf=token;
  if (!res.ok) {
    const detail = payload.message ?? payload.error;
    throw new ApiError(res.status, typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.join('. ') : res.status === 401 ? 'Войди в аккаунт.' : 'Запрос не выполнен. Попробуй ещё раз.');
  }
  return payload as T;
}
const isRejected = (error: unknown) => error instanceof ApiError && error.status === 401;
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Не удалось выполнить действие.';
function getWorlds(data: {worlds?: World[]} | World[]):World[] { return Array.isArray(data) ? data : data.worlds ?? []; }
function getWorld(data: {world?: World} | World):World { return 'id' in data ? data : data.world!; }
function getUser(data:{user?:Account} | Account):Account { return 'id' in data ? data : data.user!; }

function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}) {
  const el=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog = el.current;
    dialog?.showModal();
    return ()=>dialog?.close();
  },[]);
  return <dialog className="dialog overlay" ref={el} aria-labelledby="modal-heading" onCancel={e=>{ e.preventDefault();onClose(); }} onClick={e=>{ if(e.target === e.currentTarget) {const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) onClose();} }}>
    <div className="panel-heading"><h2 id="modal-heading">{title}</h2><button className="secondary-button" type="button" onClick={onClose} aria-label="Закрыть окно">✕</button></div>{children}
  </dialog>;
}
function MetricGrid({report, simple=false}:{report:Report;simple?:boolean}) {
  const m=report.metrics;
  const data = [['Показы',number(m.impressions)],['Клики',number(m.clicks)],['Новые визиты из рекламы',number(m.conversions)],['Расходы на рекламу',money(m.spend)],['Выручка',money(m.revenue)],['Прибыль',money(m.profit)],['CTR',percent(m.ctr)],['CPC',money(m.cpc)],['CPM',money(m.cpm)],['CR',percent(m.cr)],['CPA',money(m.cpa)],['ROAS',m.roas==null?'—':number(m.roas)+'×'],['ROMI',percent(m.romi)],['CAC',money(m.cac)],['LTV',money(m.ltv)],['Повторные посещения',number(m.returning)],['Операционные расходы',money(m.operatingCosts)]];
  return <><dl className="metric-grid">{(simple ? data.slice(0,6) : data).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {!simple && m.metricsNote && <p>{m.metricsNote}</p>}
    {m.comparison && <div className="table-scroll"><table><caption>Сравнение предложений A/B</caption><thead><tr>{['Предложение','Показы','Клики','Визиты','CR','Расходы'].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{m.comparison.map((v,i)=><tr key={v.offer}><th scope="row">{i===0?'A':'B'} · {options.offer.find(([key])=>key===v.offer)?.[1]??v.offer}</th><td>{number(v.impressions)}</td><td>{number(v.clicks)}</td><td>{number(v.conversions)}</td><td>{percent(v.cr)}</td><td>{money(v.cost)}</td></tr>)}</tbody></table></div>}
  </>;
}
function CampaignHistory({world}:{world:World}) {
  return <div className="table-scroll"><table><caption>Отчёты кампаний по неделям</caption><thead><tr>{['Неделя','Канал','Показы','Клики','CPA','Прибыль'].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{world.state.history.map(r=><tr key={r.week}><th scope="row">{r.week}</th><td>{options.channel.find(([id])=>id===r.decision?.channel)?.[1]??'—'}</td><td>{number(r.metrics.impressions)}</td><td>{number(r.metrics.clicks)}</td><td>{money(r.metrics.cpa)}</td><td>{money(r.metrics.profit)}</td></tr>)}</tbody></table></div>;
}
export default function App() {
  const [user,setUser]=useState<Account|null>(null);
  const [worlds,setWorlds]=useState<World[]>([]);
  const [worldId,setWorldId]=useState<string>();
  const world = worlds.find(w=>w.id===worldId) ?? worlds[0];
  const state=world?.state;
  const chapter=state?.chapter ?? 1;
  const lesson=lessons[Math.min(5,chapter-1)] ?? lessons[0];
  const latest=state?.history?.[0];
  const [screen,setScreen]=useState<Screen>('world');
  const [modal,setModal]=useState<Dialog|null>(null);
  const [mode,setMode]=useState<'login'|'register'>('register');
  const [pending,setPending]=useState(true);
  const [posting,setPosting]=useState(false);
  const [failure,setFailure]=useState('');
  const [feedback,setFeedback]=useState('');
  const [job,setJob]=useState(false);
  const [profession,setProfession]=useState<string|null>(null);
  const [showPlanned,setShowPlanned]=useState(false);
  const selectedProfession=professions.find(p=>p.id===profession);
  const [query,setQuery]=useState('');
  const [area,setArea]=useState('Все направления');
  const [avatar,setAvatar]=useState(avatarDefault);
  const [decision,setDecision]=useState<Decision>(nextDecision);
  const [motion,setMotion]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [sound,setSound]=useState(false);
  const [zoom,setZoom]=useState(false);
  const [lessonIndex,setLessonIndex]=useState<number|null>(null);
  const retry=useRef<{fingerprint:string;key:string} | null>(null);
  const actionBusy=useRef(false);
  const live=useRef<HTMLDivElement>(null);

  async function loadSession() {
    setPending(true);
    try {
      const current=getUser(await api<Account|{user:Account}>('/me'));
      setUser(current);
      const list=getWorlds(await api<World[]|{worlds:World[]}>('/worlds'));
      setWorlds(list);
      if(!list.length) setScreen('professions');
    } catch (e) {
      if(!isRejected(e)) setFailure(errorText(e));
    } finally {setPending(false);}
  }
  useEffect(()=>{void loadSession();},[]);
  useEffect(()=>{
    if(!world) return;
    setDecision(d=>({...d,budget:Math.max(0, Math.min(d.budget, state?.adLimit ?? state?.budget ?? 0))}));
  },[world?.id,state?.budget,state?.adLimit]);
  function go(to:Screen) {setScreen(to);setFailure('');setFeedback('');if(to!=='professions'){setJob(false);setProfession(null);}}
  function open(to:Dialog) {setModal(to);setFailure('');setLessonIndex(null);}
  function authMode(value:'register'|'login') {setMode(value);open('auth');}
  async function authenticate(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(actionBusy.current)return;actionBusy.current=true;setPosting(true);setFailure('');
    const form=new FormData(event.currentTarget);
    try {
      await api('/auth/'+mode,'POST', {email:form.get('email'),password:form.get('password')});
      const data=getUser(await api<Account|{user:Account}>('/me'));
      const list=getWorlds(await api<World[]|{worlds:World[]}>('/worlds'));
      setUser(data); setWorlds(list);setWorldId(list[0]?.id); setModal(null);
      setScreen(list.length ? 'world' : 'professions');
    } catch(e) {setFailure(errorText(e));} finally {actionBusy.current=false;setPosting(false);}
  }
  async function logout() {
    if(actionBusy.current)return;actionBusy.current=true;setPosting(true);setFailure('');
    try { await api('/auth/logout','POST'); csrf='';setUser(null);setWorlds([]);setWorldId(undefined);setAvatar(avatarDefault);go('world');}
    catch(e){setFailure(errorText(e));} finally {actionBusy.current=false;setPosting(false);}
  }
  function selectJob() {
    setJob(true);
    if(!user) authMode('register');
  }
  async function startWorld(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(actionBusy.current)return;actionBusy.current=true;setPosting(true);setFailure('');
    try {
      const created = getWorld(await api<World|{world:World}>('/worlds','POST',{profile:{...avatar,profession:'marketing',campaign:'cafe'}}));
      setWorlds(ws=>[created,...ws.filter(w=>w.id!==created.id)]);setWorldId(created.id);go('world');open('owner');
    } catch(e){setFailure(errorText(e));} finally {actionBusy.current=false;setPosting(false);}
  }
  async function advance(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(!world||actionBusy.current)return;actionBusy.current=true;setPosting(true);setFailure('');
    const fingerprint=JSON.stringify([world.id,world.version,decision]);
    const isRetry=retry.current?.fingerprint===fingerprint;
    const key=isRetry ? retry.current!.key : controllerKey();
    retry.current={fingerprint,key};
    try {
      const changed=getWorld(await api<World|{world:World}>(`/worlds/${world.id}/advance`,'POST',{decision,expectedVersion:world.version,idempotencyKey:key}));
      let latestWorld=changed;
      if(isRetry) {
        try {
          const fresh=getWorld(await api<World|{world:World}>(`/worlds/${world.id}`));
          if(fresh.version>latestWorld.version) latestWorld=fresh;
        } catch { /* The confirmed action remains useful if resync is unavailable. */ }
      }
      setWorlds(ws=>ws.map(w=>w.id===latestWorld.id && w.version<=latestWorld.version ? latestWorld : w));setWorldId(changed.id);setModal(null);setScreen('world');
      setFeedback(latestWorld.version>changed.version ? 'Ход подтверждён. Показано более новое состояние мира.' : (changed.state.history?.[0]?.title || 'Неделя завершена.'));
      retry.current=null;
      window.setTimeout(()=>live.current?.focus(),0);
    } catch(e){
      if(e instanceof ApiError && e.status===409) {
        try {
          const fresh=getWorlds(await api<World[]|{worlds:World[]}>('/worlds'));
          setWorlds(fresh);
          setFailure('Мир уже изменился в другом сеансе. Показано актуальное состояние; проверь выбор перед следующим ходом.');
          retry.current=null;
        } catch {setFailure(errorText(e));}
      } else setFailure(errorText(e));
    } finally {actionBusy.current=false;setPosting(false);}
  }
  function changeZoom(){setZoom(v=>!v);}
  async function fullscreen(){
    try { if(document.fullscreenElement) await document.exitFullscreen();else if(document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();else setFeedback('В этом браузере полноэкранный режим недоступен.');}
    catch{setFeedback('Не удалось открыть полноэкранный режим.');}
  }
  const coach = state?.status==='won' ? 'Цель достигнута! Посмотри, как изменился мир.' : state ? 'Решение на этой неделе меняет следующую.' : 'Начни в «Зерне» и приведи первых постоянных гостей.';
  const selectedLesson=lessonIndex===null?lesson:lessons[lessonIndex]??lesson;
  const avatarName=world?.profile?.name ?? state?.profile?.name ?? user?.name ?? 'Путешественник';
  const worldClosed = !!state && (state.status==='won' || state.status==='completed' || state.status==='lost');
  const errorBlock = failure ? <p className="notice" role="alert">{failure}</p> : null;
  const playButton = user ? <button className="gold-button" onClick={()=>go('professions')}>Выбрать профессию</button> : <button className="gold-button" onClick={()=>authMode('register')}>Начать приключение</button>;

  const actionForm = <form onSubmit={advance}>
    <p>Выбери аудиторию, канал и предложение. Кофейня проживёт одну неделю только после твоего решения.</p>
    <div className="form-grid">
      {([[ 'audience','Аудитория' ],['channel','Канал продвижения'],['offer','Предложение'],['retention','Удержание'],['strategy','Стратегия']] as const).map(([key,label])=><label className="form-field" key={key}>{label}<select value={decision[key]} onChange={e=>setDecision(d=>({...d,[key]:e.target.value}))}>{options[key].map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>)}
      <label className="form-field">Рекламный бюджет, ₽<input type="number" min={0} max={Math.max(0,Math.min(state?.adLimit??state?.budget??0,50000))} step={1} required value={decision.budget} onChange={e=>setDecision(d=>({...d,budget:Number(e.target.value)}))}/></label>
    </div>
    {decision.strategy==='experiment' && <p>В этом тесте бюджет делится поровну между двумя предложениями. Вариант B: <strong>{decision.offer==='combo'?'Авторский кофе и сервис':'Кофе + выпечка по одной цене'}</strong>. Канал и аудитория одинаковые.</p>}
    <p>Доступно на рекламу: <strong>{money(state?.budget)}</strong>. Лимит на эту неделю: <strong>{money(Math.min(state?.adLimit??state?.budget??0,50000))}</strong>.</p>
    {state && state.history.length>0 && <details><summary>Сравнить проведённые кампании</summary><CampaignHistory world={world!}/></details>}
    {errorBlock}
    <button className="gold-button" type="submit" disabled={posting || worldClosed}>{posting?'Считаем последствия…':'Запустить игровую неделю'}</button>
  </form>;
  const dialogTitle = modal && ({owner:lesson.npc,mentor:'Кот-наставник',district:'Карта района',finances:'Касса · финансы',audience:'Посетители кофейни',sign:'Вывеска и позиционирование',ads:'Рекламный кабинет',auth:mode==='login'?'Вход в SkillTools':'Создать аккаунт'}[modal]);
  return <div className="app-shell" data-motion={motion ? 'on' : 'off'}>
    <header className="topbar">
      <button className="brand" onClick={()=>go('world')} aria-label="SkillTools, мой мир"><span className="brand-icon" aria-hidden="true"><BrandMark/></span><span><b>SkillTools</b><small>ОСВАИВАЙ ПРОФЕССИИ</small></span></button>
      <nav className="nav" aria-label="Главная навигация">{([['world','⚔ Мой мир'],['professions','✦ Профессии'],['library','▤ Библиотека'],['profile','♙ Профиль'],['pro','♛ Pro'],['settings','⚙']] as [Screen,string][]).map(([id,label])=><button key={id} onClick={()=>go(id)} aria-current={screen===id?'page':undefined} aria-label={id==='settings'?'Настройки':undefined}>{label}</button>)}<button onClick={()=>void fullscreen()} aria-label="Полноэкранный режим">⛶</button></nav>
      {!user && <button className="secondary-button sign-in" onClick={()=>authMode('login')}>Войти</button>}
    </header>
    <div className="layout">
      <aside className="sidebar" aria-label="Меню игры">
        <nav className="side-nav">{nav.map(([id,icon,label])=><button key={id} onClick={()=>go(id)} aria-current={screen===id?'page':undefined}><span aria-hidden="true">{icon}</span> {label}</button>)}</nav>
        <div className="hero-id"><span aria-hidden="true">✦</span><b>{avatarName}</b><small>{state?.xp?'Маркетолог':'Новый герой'}</small></div>
        <div className="map-path"><WorldMap onChoose={(id)=>{ go('professions'); setProfession(id);setJob(false);setQuery('');setArea('Все направления'); }}/></div>
      </aside>

      <main className="main-panel" id="main">
        {pending ? <section className="panel" aria-busy="true"><p>Загружаем твой мир…</p></section> : <>
          {!modal && errorBlock}
          {!modal && feedback && <div className="feedback" role="status" tabIndex={-1} ref={live}>{feedback}</div>}
          {screen==='world' && <>
            <section className="panel world-hero">
              <div className="panel-heading"><div><p className="eyebrow">{world?'КАМПАНИЯ 01 · МАРКЕТИНГ':'ГИЛЬДИЯ ПРОФЕССИЙ'}</p><h1>{world?'Кофейня «Зерно»':'Осваивай профессии. Создавай свой мир'}</h1></div>{state && <span className="week-badge">Неделя {state.week}</span>}</div>
              <p>{world?'Каждое решение меняет кофейню: гостей, кассу и доверие владельца.':'Освой рабочие навыки в сюжетной браузерной RPG. Первый мир — небольшая кофейня, которую предстоит развить.'}</p>
              {!world ? <><div className="scene-wrap"><Scene stage={1} visitors={12} reducedMotion={!motion} muted={!sound} onInteract={()=>{ if(user)go('professions');else authMode('register'); }}/></div>{playButton}</> : <>
                <div className={zoom?'scene-wrap scene-zoom':'scene-wrap'}><Scene stage={state!.stage} visitors={state!.visitors} reducedMotion={!motion} muted={!sound} onInteract={(id:SceneTarget)=>open(({visitors:'audience',owner:'owner',mentor:'mentor',district:'district',cash:'finances',register:'finances',finances:'finances',guests:'audience',audience:'audience',computer:'ads',ads:'ads',sign:'sign',map:'district'} as Record<string,Dialog>)[id] ?? 'owner')}/></div>
                <div className="scene-controls">
                  <button className="secondary-button" onClick={()=>open('owner')}>Владелец</button><button className="secondary-button" onClick={()=>open('district')}>Карта района</button><button className="secondary-button" onClick={()=>open('finances')}>Касса</button><button className="secondary-button" onClick={()=>open('mentor')}>Наставник</button><button className="secondary-button" onClick={()=>open('audience')}>Посетители</button><button className="secondary-button" onClick={()=>open('sign')}>Вывеска</button><button className="secondary-button" onClick={changeZoom} aria-pressed={zoom}>Масштаб</button>
                </div>
              </>}
            </section>
            {latest && <section className="panel results"><div className="panel-heading"><h2>Итоги недели {latest.week}</h2></div><p>{latest.feedback}</p>{latest.visualChanges && <p>{latest.visualChanges}</p>}{latest.competitiveEvent && <p>{latest.competitiveEvent}</p>}{latest.branch in branchHints && <p>{branchHints[latest.branch as keyof typeof branchHints]}</p>}<MetricGrid report={latest} simple/><button className="secondary-button" onClick={()=>open('finances')}>Полный финансовый отчёт</button></section>}
            {state?.forecast && <section className="panel"><h2>Прогноз на 12 недель</h2><p>Ожидаемая прибыль: <strong>{money(state.forecast.totalProfit)}</strong>. Убыточных недель: <strong>{state.forecast.badWeeks}</strong>. Риск: <strong>{({high:'высокий',medium:'средний',low:'низкий'} as Record<string,string>)[state.forecast.risk]}</strong>.</p><details><summary>План по неделям</summary><div className="table-scroll"><table><thead><tr><th>Неделя</th><th>Визиты</th><th>Реклама</th><th>Прибыль</th></tr></thead><tbody>{state.forecast.weeks.map(w=><tr key={w.week}><th scope="row">{w.week}</th><td>{number(w.visits)}</td><td>{money(w.marketing)}</td><td>{money(w.profit)}</td></tr>)}</tbody></table></div></details></section>}
            {world && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">ТЕКУЩАЯ ГЛАВА</p><h2>{lesson.title}</h2></div></div><p>{worldClosed ? state?.status==='won' ? 'Кампания завершена успешно.' : 'Кампания завершена. Итоги доступны в проектах.' : lesson.owner}</p>{!worldClosed && <button className="gold-button" onClick={()=>open('ads')}>Открыть рекламный кабинет</button>}</section>}
            <section className="panel"><div className="panel-heading"><h2>Главы кофейни</h2></div><ol className="chapter-list">{lessons.map((l,i)=><li className="chapter-row" key={l.title} data-state={i+1<chapter?'passed':i+1===chapter?'current':'locked'}><span aria-hidden="true">{i+1<chapter?'✓':i+1===chapter?'▶':'◇'}</span><div><b>{i+1}. {l.title}</b><small>{l.note}</small></div>{i+1<=chapter && world && <button className="secondary-button" onClick={()=>{open('mentor');setLessonIndex(i);}}>Разбор</button>}</li>)}</ol></section>
          </>}
          {screen==='professions' && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">ГИЛЬДИЯ ПРОФЕССИЙ</p><h1>{job&&user ? 'Создай своего героя' : selectedProfession ? 'Учебные вакансии' : 'Выбери профессию'}</h1></div></div>
            {job && user ? <form onSubmit={startWorld}>
              <p>Учебная вакансия: <strong>маркетолог кофейни «Зерно»</strong>. Начальный уровень, без вступительного теста.</p>
              <div className="form-grid">
                <label className="form-field">Имя героя<input required maxLength={40} autoComplete="off" value={avatar.name} onChange={e=>setAvatar(p=>({...p,name:e.target.value}))}/></label>
                {([['appearance','Внешность',['Смуглая','Светлая','Тёмная']],['hair','Причёска',['Короткая','Волнистая','Собранная']],['hairColor','Цвет волос',['Каштановые','Рыжие','Серебристые']],['clothing','Цвет одежды',['Фиолетовый','Синий','Зелёный']],['avatar','Аватар',['Путешественник','Искатель','Следопыт']],['goal','Цель',['Испытать профессию','Развить навыки','Собрать портфолио']],['level','Уровень',['Начинающий','Знаком с основами']]] as const).map(([key,label,values])=><label className="form-field" key={key}>{label}<select value={avatar[key]} onChange={e=>setAvatar(p=>({...p,[key]:e.target.value}))}>{values.map(v=><option key={v}>{v}</option>)}</select></label>)}
              </div>
              <button type="submit" className="gold-button" disabled={posting}>{posting?'Открываем кофейню…':'Начать работу'}</button>{' '}
              <button type="button" className="secondary-button" onClick={()=>setJob(false)}>Назад к профессиям</button>
            </form> : selectedProfession ? <>
              <button className="secondary-button" onClick={()=>setProfession(null)}>Все профессии</button>
              <h2>{selectedProfession.title}</h2><p>{selectedProfession.summary}</p>
              <div className="catalog-grid">{jobs.filter(j=>j.professionId===profession).map(j=><article className="job-card" key={j.id}>
                <p className="eyebrow">УЧЕБНАЯ ВАКАНСИЯ</p><h3>{j.title}</h3><p><strong>{j.company}</strong> · {j.difficulty}</p><p>{j.description}</p><p>{j.state}</p><p><strong>Задача мира:</strong> {j.problem}</p>
                <details><summary>Задачи и требования</summary><ul>{j.tasks.map((t:string)=><li key={t}>{t}</li>)}</ul><p>{j.skills.join(', ')}</p><p>{j.requirements}</p></details>
                {j.available ? <button className="gold-button" onClick={selectJob}>Выбрать вакансию</button> : <p className="notice">Кампания пока недоступна.</p>}
              </article>)}</div>
              {!jobs.some(j=>j.professionId===profession) && <p>Учебные вакансии этого направления ещё не опубликованы.</p>}
            </> : <>
              <div className="form-grid">
                <label className="form-field">Поиск профессии<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Например, маркетолог"/></label>
                <label className="form-field">Направление<select value={area} onChange={e=>setArea(e.target.value)}>{['Все направления',...new Set(professions.map(p=>p.category))].map(a=><option key={a}>{a}</option>)}</select></label>
              </div>
              <label><input type="checkbox" checked={showPlanned} onChange={e=>setShowPlanned(e.target.checked)}/> Показывать все запланированные направления</label>
              <div className="catalog-grid">{professions.filter((p,i)=>(i<4||showPlanned||query.trim()||area!=='Все направления')&&(area==='Все направления'||area===p.category) && (p.title+' '+p.summary+' '+p.skills.join(' ')).toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru').trim())).map(p=>
                <article className="job-card" key={p.id}><div className="job-icon" aria-hidden="true">{professionIcons[p.id]||'◇'}</div><h2>{p.title}</h2><p>{p.summary}</p><p><strong>Навыки:</strong> {p.skills.join(', ')}</p><p><strong>Мир:</strong> {p.world}</p><p>{p.difficulty} · {p.requirements}</p><p>{p.example}</p>{jobs.some(j=>j.professionId===p.id) ? <button className={p.available?'gold-button':'secondary-button'} onClick={()=>{setProfession(p.id);setJob(false);}}>{p.available?'Выбрать профессию':'Посмотреть будущие вакансии'}</button> : <p>Запланировано</p>}</article>)}</div>
            </>}
            {worlds.length>0&&<div className="panel"><h2>Сохранённые миры</h2>{worlds.map(w=><button className="secondary-button" key={w.id} onClick={()=>{setWorldId(w.id);go('world');}}>«Зерно» · {w.profile?.name ?? 'Герой'} · Неделя {w.state.week}</button>)}</div>}
          </section>}
          {screen==='tasks' && <section className="panel"><h1>Рабочие задачи</h1>{world ? <><h2>{lesson.title}</h2><p>{lesson.owner}</p><button className="secondary-button" onClick={()=>open('mentor')}>Изучить материал</button>{' '}{!worldClosed && <button className="gold-button" onClick={()=>open('ads')}>Принять решение</button>}</> : <><p>Задачи открываются после выбора учебной вакансии.</p>{playButton}</>}</section>}
          {screen==='library' && <section className="panel"><h1>Библиотека знаний</h1><p>Короткие материалы по маркетингу. Их можно открыть в любой момент.</p>{lessons.map(l=><details key={l.title}><summary>{l.title} · {l.note}</summary><p>{l.lesson}</p><p><strong>Пример:</strong> {l.example}</p></details>)}<h2>Словарь метрик</h2>{glossary.map(item=><details key={item.term}><summary>{item.term} · {item.name}</summary><p><strong>{item.formula}</strong></p><p>{item.meaning}</p></details>)}</section>}
          {screen==='skills' && <section className="panel"><h1>Навыки</h1><p>{state?.week ? 'По отмеченным темам ты уже применял знания на практике.' : 'Примени знания в игре, чтобы здесь появились изученные темы.'}</p><ol className="chapter-list">{lessons.map((l,i)=><li className="chapter-row" key={l.title}><span>{state?.history?.some(h=>h.chapter===i+1)?'✓':'◇'}</span><b>{l.note}</b><button className="secondary-button" onClick={()=>{open('mentor');setLessonIndex(i);}}>Материал</button></li>)}</ol></section>}
          {screen==='projects' && <section className="panel"><h1>Учебные проекты</h1><p>Здесь собраны решения и результаты в выбранном мире. Это учебный опыт.</p>{state?.history?.length ? state.history.map(r=><details key={r.week}><summary>Неделя {r.week} · {r.title}</summary><p>{r.feedback}</p><MetricGrid report={r}/></details>) : <p>Первый отчёт появится после игровой недели.</p>}</section>}
          {screen==='achievements' && <section className="panel"><h1>Достижения</h1><dl className="status-grid"><div><dt>☕ Первая неделя</dt><dd>{state?.week?'Открыто':'Заверши первую неделю'}</dd></div><div><dt>✦ Кофейня растёт</dt><dd>{(state?.stage??0)>1?'Открыто':'Достигни второй стадии кофейни'}</dd></div><div><dt>♛ Дело пошло</dt><dd>{state?.status==='won'?'Открыто':'Успешно заверши кампанию'}</dd></div></dl></section>}
          {screen==='profile' && <section className="panel"><h1>Профиль</h1>{user ? <><p>{user.email}</p><p>Герой: <strong>{avatarName}</strong></p><p>Активных миров: {worlds.filter(w=>w.state.status==='active').length}</p><button className="secondary-button" onClick={()=>void logout()} disabled={posting}>Выйти</button></> : <button className="gold-button" onClick={()=>authMode('login')}>Войти</button>}</section>}
          {screen==='pro' && <section className="panel"><p className="eyebrow">ДЕМОНСТРАЦИЯ · БЕЗ ОПЛАТЫ</p><h1>SkillTools Pro</h1><p>Базовый мир и основные знания бесплатны. Дополнительные кампании и комплексные проекты пока запланированы. Оплата не подключена.</p><button className="gold-button" onClick={()=>go('professions')}>Открыть доступные кампании</button></section>}
          {screen==='settings' && <section className="panel"><h1>Настройки</h1><div className="settings-options"><label><input type="checkbox" checked={motion} onChange={e=>setMotion(e.target.checked)}/> Игровые анимации</label><label><input type="checkbox" checked={sound} onChange={e=>setSound(e.target.checked)}/> Звуки сцены</label></div><p>Эти настройки применяются к текущему сеансу.</p><button className="secondary-button" onClick={()=>void fullscreen()}>Переключить полноэкранный режим</button></section>}
        </>}
      </main>
      <aside className="status-panel" aria-label="Статистика мира">
        <section className="panel player-panel"><div className="hero-id"><span aria-hidden="true"><HeroPortrait variant={Math.max(0,['Путешественник','Искатель','Следопыт'].indexOf(world?.profile?.avatar ?? state?.profile?.avatar ?? 'Путешественник'))}/></span><b>{avatarName}</b><small>{state?.xp?'Стажёр':'Новичок'}</small></div><p>Опыт: {number(state?.xp??0)} XP</p><progress className="meter" aria-label="Опыт до следующего уровня" value={(state?.xp??0)%100} max="100"/></section>
        <section className="panel mentor-panel"><span aria-hidden="true"><CatPortrait/></span><div><b>Кот-наставник</b><p>{coach}</p></div></section>
        <section className="panel"><h2>Состояние мира</h2><dl className="status-grid"><div><dt>Доверие владельца</dt><dd>{state?.trust ?? 70}/100</dd></div><div><dt>Бюджет рекламы</dt><dd>{money(state?.budget??50000)}</dd></div><div><dt>Гостей в день</dt><dd>{number(state?.visitors??12)}</dd></div><div><dt>Прибыль за неделю</dt><dd>{money(state?.profit)}</dd></div>{state && <><div><dt>Касса</dt><dd>{money(state.cash)}</dd></div><div><dt>Репутация</dt><dd>{state.reputation??0}/100</dd></div></>}<div><dt>Прогресс</dt><dd>{chapter}/6</dd></div></dl></section>
        <section className="panel"><h2>Твои достижения</h2><div className="award-icons" aria-label="Значки достижений"><span data-unlocked={!!state?.week} title="Первая неделя">☕</span><span data-unlocked={(state?.stage??0)>1} title="Кофейня растёт">✦</span><span data-unlocked={state?.status==='won'} title="Дело пошло">♛</span></div></section>
        <section className="panel pro-panel"><h2>♛ SkillTools Pro</h2><p>Дополнительные миры и сложные задания.</p><button className="gold-button" onClick={()=>go('pro')}>Узнать больше</button></section>
      </aside>
    </div>
    <nav className="mobile-nav" aria-label="Мобильная навигация">{([['world','⌂ Мир'],['professions','✦ Карта'],['tasks','⚔ Задачи'],['library','▤ Знания'],['profile','♙ Профиль'],['settings','⚙']] as [Screen,string][]).map(([id,label])=><button key={id} onClick={()=>go(id)} aria-current={screen===id?'page':undefined} aria-label={id==='settings'?'Настройки':undefined}>{label}</button>)}</nav>
    {modal && dialogTitle && <Modal title={dialogTitle} onClose={()=>{setModal(null);setFailure('');}}>
      {modal==='auth' && <form onSubmit={authenticate}>
        <div className="form-grid"><label className="form-field">Электронная почта<input type="email" autoComplete="email" name="email" required/></label><label className="form-field">Пароль<input type="password" autoComplete={mode==='register'?'new-password':'current-password'} name="password" minLength={8} required/></label></div>
        {mode==='register'&&<p>Пароль должен содержать минимум 8 символов.</p>}{errorBlock}<button type="submit" className="gold-button" disabled={posting}>{posting?'Подожди…':mode==='register'?'Зарегистрироваться':'Войти'}</button>{' '}
        <button type="button" className="secondary-button" onClick={()=>authMode(mode==='register'?'login':'register')}>{mode==='register'?'У меня есть аккаунт':'Новый аккаунт'}</button>
      </form>}
      {modal==='owner' && <><p className="eyebrow">{lesson.title}</p><p>{lesson.owner}</p><button className="gold-button" onClick={()=>open('mentor')}>Поговорить с наставником</button></>}
      {modal==='mentor' && <><p className="eyebrow">{selectedLesson.note}</p><p>{selectedLesson.lesson}</p><p><strong>Пример:</strong> {selectedLesson.example}</p><p><strong>Задача:</strong> {selectedLesson.objective}</p><details><summary>Подсказки</summary><ul>{selectedLesson.hints.map(h=><li key={h}>{h}</li>)}</ul></details>{world&&<button className="gold-button" onClick={()=>open(chapter===1?'district':'ads')}>{chapter===1?'Изучить район':'Применить в кофейне'}</button>}</>}
      {modal==='district' && <><div className="catalog-grid">{district.map(d=><article className="job-card" key={d.id}><h3>{d.name}</h3><p>{d.profile}</p><p>{d.traffic}. Средний чек: {money(d.averageCheck)}.</p><p><strong>Предложение:</strong> {d.bestOffer}</p><p>{d.notes}</p></article>)}</div><button className="gold-button" onClick={()=>open('ads')} disabled={worldClosed}>Составить кампанию</button></>}
      {modal==='finances' && <>{latest?<><p>Неделя {latest.week} · {latest.title}</p><MetricGrid report={latest}/></>:<p>Пока нет отчётов. Стартовый чек 450 ₽, валовая маржа 60%. Запусти первую неделю, чтобы увидеть доходы и расходы.</p>}</>}
      {modal==='audience' && <><p>Сейчас: <strong>{number(state?.visitors)}</strong> гостей в день.{latest&&<> Повторные визиты за неделю: <strong>{number(latest.metrics.returning)}</strong>.</>}</p><button className="secondary-button" onClick={()=>open('district')}>Изучить сегменты</button></>}
      {modal==='sign' && <><p>Позиционирование помогает клиенту понять, почему выбрать именно твою кофейню. Попробуй комбо для студентов или авторский кофе для жителей района.</p><button className="secondary-button" onClick={()=>open('ads')} disabled={worldClosed}>Выбрать предложение</button></>}
      {modal==='ads' && actionForm}
    </Modal>}
  </div>;
}
