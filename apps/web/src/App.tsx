import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Scene, { BrandMark, CatPortrait, HeroPortrait, WorldMap, type SceneTarget } from './Scene';
import { chapters, district, glossary, branchHints } from '../../../content/marketing.mjs';
import { professions, jobs } from '../../../content/catalog.mjs';
import { techTracks } from '../../../content/tech-tracks.mjs';
import { marketingWorlds } from '../../../content/marketing-worlds.mjs';
import { specialtyWorlds } from '../../../content/specialty-worlds.mjs';
import { cafeDemoChoices } from '../../../content/cafe-demo.mjs';
import type { Grade, TechDecision, TechState, TrackId, TrackDefinition } from './TechWorld';
import type { AuthoredCampaign, AuthoredState } from './AuthoredWorld';
import CampaignCheckpoints from './CampaignCheckpoints';
import OfflineTurns, {queueOfflineTurn} from './OfflineTurns';
import OfflinePractice from './OfflinePractice';
import OfflineCafeCampaign from './OfflineCafeCampaign';
import OfflineWorldPack from './OfflineWorldPack';
import {CAFE_TRIAL_KEY,readCafeTrial,keepCafeTrial,forgetCafeTrial,type CafeTrial,type CafeDemoChoice} from './cafe-trial';
import {createGameAudio,chooseGameCue} from './game-audio.mjs';
import type {PortfolioDecision,CampaignResult,DelayedSeoResult} from './AdPortfolio';

const guidedTracks:Record<TrackId,TrackDefinition>={...techTracks,...marketingWorlds,...specialtyWorlds};
const advancedJobs=new Set(['mobile-app','b2b']);
const initialTrackByJob:Record<string,string>={cafe:'marketing',startup:'python','web-studio':'javascript',analytics:'sql'};
const trackForJob=(job:{id:string;professionId:string})=>initialTrackByJob[job.id]??(Object.hasOwn(specialtyWorlds,job.professionId)?job.professionId:job.id);
const jobAvailable=(job:{id:string;available:boolean})=>job.available||Object.hasOwn(marketingWorlds,job.id);
const TechWorld = lazy(()=>import('./TechWorld'));
const AuthoredWorld = lazy(()=>import('./AuthoredWorld'));
const AdPortfolio = lazy(()=>import('./AdPortfolio'));
const CampaignBreakdown = lazy(()=>import('./AdPortfolio').then(m=>({default:m.CampaignBreakdown})));
const CafeDemo = lazy(()=>import('./CafeDemo'));
const PortfolioExport = lazy(()=>import('./PortfolioExport'));
const AccountSecurity = lazy(()=>import('./AccountSecurity'));
const AdminPanel = lazy(()=>import('./AdminPanel'));
const MarketingConfigPanel = lazy(()=>import('./MarketingConfigPanel'));
const LearningEvidence = lazy(()=>import('./LearningEvidence'));
const PracticePanel = lazy(()=>import('./PracticePanel'));
const ReviewLibrary = lazy(()=>import('./ReviewLibrary'));
const PublishedPortfolio = lazy(()=>import('./PublishedPortfolio'));
const PublicPortfolio = lazy(()=>import('./PublishedPortfolio').then(m=>({default:m.PublicPortfolio})));
const PlanPanel = lazy(()=>import('./PlanPanel'));
const ProWorkshops = lazy(()=>import('./ProWorkshops'));
const SupportPanel = lazy(()=>import('./SupportPanel'));
const staffRoles=['content_editor','reviewer','support','administrator'] as const;
type StaffRole=(typeof staffRoles)[number];
const isStaff=(role:unknown):role is StaffRole=>staffRoles.some(r=>role===r);

type Profile = { name: string; hair: string; hairColor: string; clothing: string; avatar: string; appearance: string; goal: string; level: string };
type Account = { id: string; email: string; name?: string; csrfToken?: string; emailVerified?:boolean; verificationRequired?:boolean };
type EmailMode='forgot'|'resend'|'verify'|'reset'|'change-request'|'change-email';
const consumesEmailToken=(mode:EmailMode)=>mode==='verify'||mode==='reset'||mode==='change-email';
type OAuthProvider='google'|'github';
const providerLabels:Record<OAuthProvider,string>={google:'Google',github:'GitHub'};
const providerOrigins:Record<OAuthProvider,string>={google:'https://accounts.google.com',github:'https://github.com'};
const isProvider=(v:unknown):v is OAuthProvider=>v==='google'||v==='github';
const oauthErrors:Record<string,string>={
  'account-exists':'Этот адрес уже связан с аккаунтом. Войди исходным способом.',
  'not-verified':'Провайдер не подтвердил адрес почты. Подтверди его у провайдера и повтори вход.',
  'failed':'Не удалось завершить внешний вход. Попробуй ещё раз.',
  'cancelled':'Внешний вход отменён.',
};
const canPlay=(account:Account)=>!account.verificationRequired||account.emailVerified===true;
type Comparison = {offer:string;impressions:number;clicks:number;conversions:number;cr:number|null;cost:number};
type Report = { week: number; chapter: number; branch: string; title: string; feedback: string; visualChanges?: string | null; competitiveEvent?: string | null; decision?: Decision|PortfolioDecision; metrics: { [key:string]:unknown; impressions?:number;clicks?:number;conversions?:number;currentImpressions?:number;currentClicks?:number;currentConversions?:number;spend?:number;revenue?:number;profit?:number;ctr?:number|null;cpc?:number|null;cpm?:number|null;cr?:number|null;cpa?:number|null;roas?:number|null;romi?:number|null;cac?:number|null;ltv?:number|null;returning?:number;operatingCosts?:number; comparison?: Comparison[]|null; campaigns?:CampaignResult[]; delayedSeoCampaigns?:DelayedSeoResult[]; metricsNote?:string; } };
type CafeState = {
  week: number; budget: number; trust: number; visitors: number; profit: number; xp: number;
  chapter: number; stage: number; status: string; history: Report[]; profile?: Profile; reputation?: number; cash?:number; adLimit?: number; config?:{averageCheck?:number;grossMargin?:number}; forecast?: {totalProfit:number;badWeeks:number;risk:string;weeks:{week:number;visits:number;marketing:number;revenue:number;profit:number}[]} | null;
};
type WorldBase = {id:string;version:number;profile?:Profile;paused?:boolean};
type CafeWorld=WorldBase & {state:CafeState};
type TechWorldRecord=WorldBase & {state:TechState};
type AuthoredWorldRecord=WorldBase & {state:AuthoredState};
export type World=CafeWorld|TechWorldRecord|AuthoredWorldRecord;
const isTechWorld=(w:World|undefined):w is TechWorldRecord=>!!w&&'trackId' in w.state&&Object.hasOwn(guidedTracks,w.state.trackId);
const isAuthoredWorld=(w:World|undefined):w is AuthoredWorldRecord=>!!w&&'trackId' in w.state&&w.state.trackId==='authored';
const isCafeWorld=(w:World|undefined):w is CafeWorld=>!!w&&!isTechWorld(w)&&!isAuthoredWorld(w);
const titleOf=(w:World)=>isAuthoredWorld(w)?w.state.title:isTechWorld(w)?guidedTracks[w.state.trackId].company:'Кофейня «Зерно»';
const periodOf=(w:World)=>isAuthoredWorld(w)?'Ход '+w.state.period:isTechWorld(w)?guidedTracks[w.state.trackId].period+' '+w.state.period:'Неделя '+w.state.week;
function audioProgress(w:World){
  if(isCafeWorld(w))return {level:Math.floor(w.state.xp/100),achievements:[w.state.week>0?'first':'',w.state.stage>1?'growth':'',w.state.status==='won'?'final':''].filter(Boolean)};
  if(isAuthoredWorld(w))return {level:Math.floor(w.state.metrics.xp/100),achievements:[w.state.period>0?'first':'',w.state.status==='complete'?'final':''].filter(Boolean)};
  return {level:0,achievements:[w.state.period>0?'first':'',w.state.period>1?'growth':'',w.state.status==='complete'?'final':''].filter(Boolean)};
}
const campaignRevisionId=(c:AuthoredCampaign)=>c.revisionId??c.id;
const technicalPages=['world','tasks','projects','skills','achievements'] as const;
type TechnicalPage=(typeof technicalPages)[number];
const isTechnicalPage=(screen:Screen):screen is TechnicalPage=>technicalPages.some(p=>p===screen);
type Screen = 'world' | 'tasks' | 'professions' | 'community' | 'library' | 'profile' | 'support' | 'skills' | 'projects' | 'achievements' | 'pro' | 'settings';
type Dialog = 'owner' | 'mentor' | 'district' | 'finances' | 'audience' | 'sign' | 'ads' | 'auth' | 'email';
type Decision = { audience: string; channel: string; offer: string; budget: number; retention: string; strategy: string };
const isPortfolioDecision=(input:Decision|PortfolioDecision|undefined):input is PortfolioDecision=>!!input&&'campaigns' in input&&Array.isArray(input.campaigns);
const nextDecision = {audience:'students',channel:'social',offer:'combo',budget:4500,retention:'none',strategy:'balanced'};
const avatarDefault = {name:'',hair:'Короткая',hairColor:'Каштановые',clothing:'Фиолетовый',avatar:'Путешественник',appearance:'Смуглая',goal:'Испытать профессию',level:'Начинающий'};
const nav: [Screen, string, string][] = [
  ['world','⌂','Мой мир'], ['tasks','⚔','Рабочие задачи'], ['professions','✦','Карта профессий'],
  ['community','▣','Авторские сценарии'], ['projects','◇','Мои проекты'], ['skills','▥','Навыки'], ['achievements','♛','Достижения'], ['library','▤','Справочник'], ['support','?','Поддержка']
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
class ApiError extends Error { constructor(public status: number, message: string, public grade?:Grade, public code?:string) { super(message); } }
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
    throw new ApiError(res.status, typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.join('. ') : res.status === 401 ? 'Войди в аккаунт.' : 'Запрос не выполнен. Попробуй ещё раз.', payload.grade?.passed===false&&typeof payload.grade?.message==='string'?payload.grade as Grade:undefined, typeof payload.code==='string'?payload.code:undefined);
  }
  return payload as T;
}
const isRejected = (error: unknown) => error instanceof ApiError && error.status === 401;
const errorText = (error: unknown) => error instanceof Error && error.message!=='Failed to fetch' ? error.message : 'Не удалось связаться с сервером.';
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
  const delayed=!!m.delayedSeoCampaigns?.length;
  const data = [['Показы',number(m.currentImpressions??m.impressions)],['Клики',number(m.currentClicks??m.clicks)],['Новые визиты из рекламы',number(m.currentConversions??m.conversions)],['Расходы на рекламу',money(m.spend)],['Выручка',money(m.revenue)],['Прибыль',money(m.profit)],['CTR',percent(m.ctr)],['CPC',money(m.cpc)],['CPM',money(m.cpm)],['CR',percent(m.cr)],['CPA',money(m.cpa)],['ROAS',m.roas==null?'—':number(m.roas)+'×'],['ROMI',percent(m.romi)],['CAC',money(m.cac)],['LTV',money(m.ltv)],['Повторные посещения',number(m.returning)],['Операционные расходы',money(m.operatingCosts)]];
  return <><dl className="metric-grid">{(simple ? data.slice(0,6) : data).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {delayed&&m.currentImpressions!==undefined&&<p>Показы, клики и визиты выше относятся к текущим кампаниям. С учётом прошлых SEO-запусков: {number(m.impressions)} показов, {number(m.clicks)} кликов, {number(m.conversions)} визитов.</p>}
    {(m.campaigns||m.delayedSeoCampaigns)&&<Suspense fallback={<p aria-busy="true">Загружаем отчёт по кампаниям…</p>}><CampaignBreakdown results={m.campaigns} delayedResults={m.delayedSeoCampaigns}/></Suspense>}
    {!simple && m.metricsNote && <p>{m.metricsNote}</p>}
    {m.comparison && <div className="table-scroll"><table><caption>Сравнение предложений A/B</caption><thead><tr>{['Предложение','Показы','Клики','Визиты','CR','Расходы'].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{m.comparison.map((v,i)=><tr key={v.offer}><th scope="row">{i===0?'A':'B'} · {options.offer.find(([key])=>key===v.offer)?.[1]??v.offer}</th><td>{number(v.impressions)}</td><td>{number(v.clicks)}</td><td>{number(v.conversions)}</td><td>{percent(v.cr)}</td><td>{money(v.cost)}</td></tr>)}</tbody></table></div>}
  </>;
}
function CampaignHistory({world}:{world:CafeWorld}) {
  return <div className="table-scroll"><table><caption>Отчёты кампаний по неделям</caption><thead><tr>{['Неделя','Каналы','Показы','Клики','CPA','Прибыль'].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{world.state.history.map(r=>{
    const decision=r.decision,channels=isPortfolioDecision(decision)?[...new Set(decision.campaigns.filter(line=>line.active).map(line=>line.channel))]:[decision?.channel];
    return <tr key={r.week}><th scope="row">{r.week}</th><td>{channels.map(channel=>options.channel.find(([id])=>id===channel)?.[1]).filter(Boolean).join(', ')||'—'}</td><td>{number(r.metrics.currentImpressions??r.metrics.impressions)}</td><td>{number(r.metrics.currentClicks??r.metrics.clicks)}</td><td>{money(r.metrics.cpa)}</td><td>{money(r.metrics.profit)}</td></tr>;
  })}</tbody></table></div>;
}
export default function App() {
  const [user,setUser]=useState<Account|null>(null);
  const [trialDraft,setTrialDraft]=useState<CafeTrial|null>(readCafeTrial);
  const [restrictionUntil,setRestrictionUntil]=useState<string|null>(null);
  const migrateAfterAuth=useRef(false);
  const [online,setOnline]=useState(()=>navigator.onLine);
  const [requestedPractice,setRequestedPractice]=useState<string|undefined>();
  const activeAccount=useRef<string|undefined>(undefined);
  activeAccount.current=user?.id;
  const [staff,setStaff]=useState<{accountId:string;role:StaffRole}|null>(null);
  const [worlds,setWorlds]=useState<World[]>([]);
  const hasCafe=worlds.some(isCafeWorld);
  const [worldId,setWorldId]=useState<string>();
  const advancedUnlocked=worlds.some(w=>isCafeWorld(w)&&((w.state.week>=4&&w.state.chapter>=5)||['won','completed'].includes(w.state.status)));
  const world = worlds.find(w=>w.id===worldId) ?? worlds[0];
  const techWorld=isTechWorld(world)?world:undefined;
  const authoredWorld=isAuthoredWorld(world)?world:undefined;
  const cafeWorld=isCafeWorld(world)?world:undefined;
  const state=cafeWorld?.state;
  const chapter=state?.chapter ?? 1;
  const lesson=lessons[Math.min(5,chapter-1)] ?? lessons[0];
  const latest=state?.history?.[0];
  const recentPortfolio=state?.history?.find(report=>isPortfolioDecision(report.decision));
  const [screen,setScreen]=useState<Screen>('world');
  const [modal,setModal]=useState<Dialog|null>(null);
  const [adMode,setAdMode]=useState<'single'|'portfolio'>('single');
  const [mode,setMode]=useState<'login'|'register'>('register');
  const [emailActions,setEmailActions]=useState(false);
  const [providers,setProviders]=useState<OAuthProvider[]>([]);
  const [published,setPublished]=useState<AuthoredCampaign[]>([]);
  const [publicPortfolioSlug,setPublicPortfolioSlug]=useState<string|null>(()=>{
    const value=new URLSearchParams(location.hash.slice(1)).get('portfolio');
    return value&&/^[A-Za-z0-9_-]{32}$/.test(value)?value:null;
  });
  const [publishedPending,setPublishedPending]=useState(false);
  const [publishedError,setPublishedError]=useState('');
  const [selectedAuthored,setSelectedAuthored]=useState<AuthoredCampaign|null>(null);
  const [authoredName,setAuthoredName]=useState('');
  const [emailMode,setEmailMode]=useState<EmailMode>('forgot');
  const [emailValue,setEmailValue]=useState('');
  const [emailToken,setEmailToken]=useState('');
  const [emailNotice,setEmailNotice]=useState('');
  const [pending,setPending]=useState(true);
  const [posting,setPosting]=useState(false);
  const [failure,setFailure]=useState('');
  const [feedback,setFeedback]=useState('');
  const [job,setJob]=useState<string|null>(null);
  const [taskGrade,setTaskGrade]=useState<Grade>();
  const selectedJob=jobs.find(j=>j.id===job);
  const [profession,setProfession]=useState<string|null>(null);
  const [showPlanned,setShowPlanned]=useState(false);
  const selectedProfession=professions.find(p=>p.id===profession);
  const [query,setQuery]=useState('');
  const [area,setArea]=useState('Все направления');
  const [avatar,setAvatar]=useState(avatarDefault);
  const [decision,setDecision]=useState<Decision>(nextDecision);
  const [motionChoice,setMotionChoice]=useState<boolean|null>(null);
  const [reduceMotion,setReduceMotion]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const motion=motionChoice??!reduceMotion;
  const [sound,setSound]=useState(false);
  const [settingsPending,setSettingsPending]=useState(false);
  const [gameAudio]=useState(createGameAudio);
  const settingsBusy=useRef(false);
  const [zoom,setZoom]=useState(false);
  const [lessonIndex,setLessonIndex]=useState<number|null>(null);
  const retry=useRef<{fingerprint:string;key:string} | null>(null);
  const actionBusy=useRef(false);
  const live=useRef<HTMLDivElement>(null);
  useEffect(()=>{gameAudio.setEnabled(sound);},[gameAudio,sound]);
  useEffect(()=>()=>gameAudio.dispose(),[gameAudio]);

  async function loadSession() {
    if(!navigator.onLine){setPending(false);return;}
    setPending(true);
    try {
      const current=getUser(await api<Account|{user:Account}>('/me'));
      setUser(current);
      const list=canPlay(current)?getWorlds(await api<World[]|{worlds:World[]}>('/worlds')):[];
      setWorlds(list);
      if(!canPlay(current))setScreen('profile');
      else if(!list.length)setScreen('professions');
    } catch (e) {
      if(!isRejected(e)) setFailure(errorText(e));
    } finally {setPending(false);}
  }
  useEffect(()=>{
    let restoreOnReconnect=!navigator.onLine;
    void loadSession();
    const update=()=>{
      setOnline(navigator.onLine);
      if(restoreOnReconnect&&navigator.onLine){restoreOnReconnect=false;void loadSession();}
    };
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  useEffect(()=>{
    const update=(event:StorageEvent)=>{if(event.key===CAFE_TRIAL_KEY||event.key===null)setTrialDraft(readCafeTrial());};
    window.addEventListener('storage',update);
    return()=>window.removeEventListener('storage',update);
  },[]);
  async function refreshRestriction(accountId:string){
    try{
      const data=await api<{restriction:{expiresAt:string}|null}>('/me/game-restriction');
      const until=data.restriction?.expiresAt;
      if(activeAccount.current===accountId)setRestrictionUntil(typeof until==='string'&&Date.parse(until)>Date.now()?until:null);
    }catch{/* Existing sessions still work with deployments lacking the optional banner. */}
  }
  useEffect(()=>{
    if(user)void refreshRestriction(user.id);
    else setRestrictionUntil(null);
  },[user?.id]);
  useEffect(()=>{
    if(!restrictionUntil)return;
    let timer:number;
    const schedule=()=>{
      const remaining=Date.parse(restrictionUntil)-Date.now();
      if(remaining<=0){setRestrictionUntil(null);return;}
      timer=window.setTimeout(schedule,Math.min(remaining+150,2_000_000_000));
    };
    schedule();
    return()=>window.clearTimeout(timer);
  },[restrictionUntil]);
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)');
    const update=(event:MediaQueryListEvent)=>setReduceMotion(event.matches);
    preference.addEventListener('change',update);
    return()=>preference.removeEventListener('change',update);
  },[]);
  useEffect(()=>{
    if(!user)return;
    const owner=user.id;
    let cancelled=false;
    setSettingsPending(true);
    void api<{motion:boolean|null;sound:boolean}>('/me/settings').then(settings=>{
      if(cancelled||activeAccount.current!==owner)return;
      setMotionChoice(typeof settings.motion==='boolean'?settings.motion:null);
      setSound(settings.sound===true);
    }).catch(()=>{/* Optional remote settings use safe defaults when unavailable. */})
      .finally(()=>{if(!cancelled&&activeAccount.current===owner)setSettingsPending(false)});
    return()=>{cancelled=true;};
  },[user?.id]);
  useEffect(()=>{
    let cancelled=false;
    void api<{emailActions:boolean;oauthProviders?:unknown[]}>('/auth/capabilities').then(c=>{
      if(!cancelled){setEmailActions(c.emailActions===true);setProviders(Array.isArray(c.oauthProviders)?[...new Set(c.oauthProviders.filter(isProvider))]:[]);}
    }).catch(()=>{/* Optional mail features remain hidden. */});
    const readEmailAction=()=>{
      const params=new URLSearchParams(location.hash.slice(1));
      const sharedPortfolio=params.get('portfolio');
      if(sharedPortfolio&&/^[A-Za-z0-9_-]{32}$/.test(sharedPortfolio)){
        setPublicPortfolioSlug(sharedPortfolio);
        return;
      }
      setPublicPortfolioSlug(null);
      const oauth=params.get('oauth');
      if(oauth){
        history.replaceState(history.state,'',location.pathname+location.search);
        if(oauth==='success'){
          void api<Account|{user:Account}>('/me').then(async data=>{
            const current=getUser(data);
            if(!current?.id)throw new Error('OAuth session unavailable');
            setUser(current);setFailure('');setModal(null);
            const list=canPlay(current)?getWorlds(await api<World[]|{worlds:World[]}>('/worlds')):[];
            setWorlds(list);setWorldId(list[0]?.id);setScreen(!canPlay(current)?'profile':list.length?'world':'professions');
            setFeedback('Вход выполнен.');
          }).catch(()=>{setMode('login');setModal('auth');setFailure(oauthErrors.failed);});
        }else{
          setMode('login');setModal('auth');setFailure(Object.hasOwn(oauthErrors,oauth)?oauthErrors[oauth]:oauthErrors.failed);
        }
        return;
      }
      const purpose=params.get('auth');
      if(purpose!=='verify'&&purpose!=='reset'&&purpose!=='change-email')return;
      const secret=params.get('token')??'';
      // Do not keep email action credentials in an application route or history entry.
      history.replaceState(history.state,'',location.pathname+location.search);
      setEmailMode(purpose);setEmailToken(secret);setEmailNotice('');setFailure('');setModal('email');
      if(!/^[a-zA-Z0-9_-]{43}$/.test(secret)){
        setEmailToken('');setFailure('Ссылка неполная или повреждена. Запроси новое письмо.');
      }
    };
    readEmailAction();
    window.addEventListener('hashchange',readEmailAction);
    return()=>{cancelled=true;window.removeEventListener('hashchange',readEmailAction);};
  },[]);
  useEffect(()=>{
    if(screen!=='community')return;
    let cancelled=false;
    setPublishedPending(true);setPublishedError('');
    void api<AuthoredCampaign[]>('/campaigns/published').then(list=>{
      if(!cancelled)setPublished(Array.isArray(list)?list.filter(c=>c&&typeof c.title==='string'&&typeof c.slug==='string'&&typeof c.revision==='number'&&typeof campaignRevisionId(c)==='string'):[]);
    }).catch(error=>{if(!cancelled)setPublishedError(errorText(error));}).finally(()=>{if(!cancelled)setPublishedPending(false);});
    return()=>{cancelled=true;};
  },[screen]);
  useEffect(()=>{
    if(!user||screen!=='settings')return;
    let cancelled=false;
    setStaff(null);
    void api<{role:unknown}>('/admin/me').then(result=>{
      if(!cancelled&&isStaff(result.role))setStaff({accountId:user.id,role:result.role});
    }).catch(()=>{/* Unauthorized roles do not see staff controls. */});
    return ()=>{cancelled=true;};
  },[user?.id,screen]);
  useEffect(()=>{
    if(!cafeWorld) return;
    setDecision(d=>({...d,budget:Math.max(0, Math.min(d.budget, state?.adLimit ?? state?.budget ?? 0))}));
  },[cafeWorld?.id,state?.budget,state?.adLimit]);
  useEffect(()=>setTaskGrade(undefined),[world?.id]);
  function go(to:Screen) {setScreen(to);setFailure('');setFeedback('');if(to!=='professions'){setJob(null);setProfession(null);}if(to!=='community')setSelectedAuthored(null);}
  function open(to:Dialog) {if(to==='ads')setAdMode(isPortfolioDecision(latest?.decision)?'portfolio':'single');setModal(to);setFailure('');setLessonIndex(null);}
  function authMode(value:'register'|'login',forTrial=false) {migrateAfterAuth.current=forTrial;setMode(value);setEmailToken('');open('auth');}
  function authenticateForEmailChange(){setMode('login');open('auth');}
  function beginGuestTransfer(){
    authMode('register',true);
  }
  function keepGuestTrial(choice:CafeDemoChoice){
    const {draft,persisted}=keepCafeTrial(choice);
    setTrialDraft(draft);beginGuestTransfer();
    if(!persisted)setFailure('Браузер не сохранил черновик между сеансами. Не закрывай эту страницу до переноса.');
  }
  function discardGuestTrial(){
    if(trialDraft)forgetCafeTrial(trialDraft.localId);
    setTrialDraft(null);migrateAfterAuth.current=false;
  }
  function selectCafeForTrial(){
    if(!user){beginGuestTransfer();return;}
    if(!canPlay(user)){go('profile');return;}
    if(hasCafe)return;
    go('professions');setProfession('marketing');setJob('cafe');
  }
  function openEmail(value:'forgot'|'resend'|'change-request',address=user?.email??''){
    setEmailMode(value);setEmailValue(address);setEmailToken('');setEmailNotice('');open('email');
  }
  async function beginOAuth(provider:OAuthProvider){
    if(actionBusy.current||!providers.includes(provider))return;
    actionBusy.current=true;setPosting(true);setFailure('');
    try {
      const result=await api<{authorizationUrl:string}>(`/auth/oauth/${provider}/start`,'POST');
      const target=new URL(result.authorizationUrl);
      if(target.origin!==providerOrigins[provider]||target.username||target.password)throw new Error(oauthErrors.failed);
      location.assign(target.href);
    } catch(e){setFailure(errorText(e));}
    finally{actionBusy.current=false;setPosting(false);}
  }
  async function submitEmail(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(actionBusy.current||(consumesEmailToken(emailMode)&&!emailToken))return;
    actionBusy.current=true;setPosting(true);setFailure('');setEmailNotice('');
    const form=new FormData(event.currentTarget);
    try {
      if(emailMode==='verify'){
        await api('/auth/verify-email','POST',{token:emailToken});
        setEmailToken('');setEmailNotice('Адрес подтверждён.');
        try {
          const refreshed=getUser(await api<Account|{user:Account}>('/me'));
          setUser(refreshed);if(canPlay(refreshed))setWorlds(getWorlds(await api<World[]|{worlds:World[]}>('/worlds')));
        } catch { /* The link is confirmed even if the viewer is signed out. */ }
      } else if(emailMode==='change-email'){
        if(!user){authenticateForEmailChange();return;}
        await api('/auth/confirm-email-change','POST',{token:emailToken});
        handleSignedOut();setEmailToken('');setModal('email');
        setEmailNotice('Адрес изменён. Войди с новой почтой.');
      } else if(emailMode==='change-request'){
        await api('/auth/change-email','POST',{currentPassword:form.get('currentPassword'),newEmail:form.get('newEmail')});
        setEmailNotice('Если новый адрес доступен, на него придёт письмо с одноразовой ссылкой.');
      } else if(emailMode==='reset'){
        const newPassword=form.get('newPassword');
        if(newPassword!==form.get('confirmPassword')){setFailure('Пароли не совпадают.');return;}
        await api('/auth/reset-password','POST',{token:emailToken,newPassword});
        handleSignedOut();setEmailToken('');setModal('email');
        setEmailNotice('Пароль изменён. Войди с новым паролем.');
      } else {
        const path=emailMode==='forgot'?'/auth/forgot-password':'/auth/resend-verification';
        await api(path,'POST',{email:emailValue.trim()});
        setEmailNotice('Если для этого адреса нужно действие, на него придёт письмо. Проверь также папку «Спам».');
      }
    } catch(e){
      if(emailMode==='change-email'&&e instanceof ApiError&&e.status===401){
        handleSignedOut();authenticateForEmailChange();setFailure('Войди с прежней почтой, чтобы подтвердить смену адреса.');
      }else setFailure(errorText(e));
    }
    finally{actionBusy.current=false;setPosting(false);}
  }
  async function authenticate(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(actionBusy.current)return;actionBusy.current=true;setPosting(true);setFailure('');
    const form=new FormData(event.currentTarget);
    try {
      await api('/auth/'+mode,'POST', {email:form.get('email'),password:form.get('password')});
      const data=getUser(await api<Account|{user:Account}>('/me'));
      const list=canPlay(data)?getWorlds(await api<World[]|{worlds:World[]}>('/worlds')):[];
      setUser(data); setWorlds(list);setWorldId(list[0]?.id); setModal(emailMode==='change-email'&&emailToken?'email':null);
      if(canPlay(data)&&migrateAfterAuth.current&&trialDraft&&!list.some(isCafeWorld)){
        setScreen('professions');setProfession('marketing');setJob('cafe');
      }else setScreen(!canPlay(data)?'profile':screen==='pro'?'pro':screen==='support'?'support':selectedAuthored?'community':list.length?'world':'professions');
      migrateAfterAuth.current=false;
    } catch(e) {setFailure(errorText(e));} finally {actionBusy.current=false;setPosting(false);}
  }
  function handleSignedOut(){
    gameAudio.setEnabled(false);
    csrf='';activeAccount.current=undefined;setUser(null);setStaff(null);setRestrictionUntil(null);setWorlds([]);setWorldId(undefined);setAvatar(avatarDefault);setTaskGrade(undefined);
    setModal(null);setDecision(nextDecision);setMotionChoice(null);setSound(false);setSettingsPending(false);retry.current=null;go('world');
  }
  async function logout() {
    if(actionBusy.current)return;actionBusy.current=true;setPosting(true);setFailure('');
    try { await api('/auth/logout','POST');handleSignedOut();}
    catch(e){setFailure(errorText(e));} finally {actionBusy.current=false;setPosting(false);}
  }
  function acceptRestored(next:World,accountId:string){
    if(activeAccount.current!==accountId)return;
    setWorlds(ws=>[next,...ws.filter(w=>w.id!==next.id)]);setWorldId(next.id);
    retry.current=null;go('world');setFeedback('Ответвление создано. Исходный мир не изменился.');
  }
  function acceptSynced(changed:World,accountId:string){
    if(activeAccount.current!==accountId)return;
    const merge=(candidate:World)=>setWorlds(ws=>{
      const before=ws.find(w=>w.id===candidate.id);
      if(before&&before.version>candidate.version)return ws;
      return before?ws.map(w=>w.id===candidate.id?candidate:w):[candidate,...ws];
    });
    const before=worlds.find(candidate=>candidate.id===changed.id);
    if(before&&changed.version===before.version+1)playTurnCue(before,changed);
    merge(changed);
    setFeedback('Сервер подтвердил локальный ход.');
    // An idempotent replay may return the original receipt, not the newest world.
    void api<World|{world:World}>(`/worlds/${changed.id}`).then(result=>{
      if(activeAccount.current===accountId)merge(getWorld(result));
    }).catch(()=>{/* Keep the confirmed server response while resync is unavailable. */});
  }
  function selectJob(id:string) {
    if(advancedJobs.has(id)&&!advancedUnlocked)return;
    setJob(id);
    if(!user) authMode('register');
  }
  function closePublicPortfolio(){
    if(new URLSearchParams(location.hash.slice(1)).has('portfolio'))
      history.replaceState(history.state,'',location.pathname+location.search);
    setPublicPortfolioSlug(null);
  }
  function selectAuthored(campaign:AuthoredCampaign){
    setSelectedAuthored(campaign);
    if(!user)authMode('register');
  }
  async function startAuthored(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const revisionId=selectedAuthored&&campaignRevisionId(selectedAuthored);
    if(!revisionId||!user||actionBusy.current)return;
    if(!canPlay(user)){go('profile');return;}
    actionBusy.current=true;setPosting(true);setFailure('');
    try{
      const next=getWorld(await api<World|{world:World}>('/worlds','POST',{trackId:'authored',revisionId,profile:{...avatar,name:authoredName}}));
      setWorlds(before=>[next,...before.filter(w=>w.id!==next.id)]);setWorldId(next.id);go('world');
    }catch(error){setFailure(errorText(error));if(error instanceof ApiError&&error.code==='GAME_RESTRICTED')void refreshRestriction(user.id);}
    finally{actionBusy.current=false;setPosting(false);}
  }
  async function startWorld(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(!selectedJob||actionBusy.current||advancedJobs.has(selectedJob.id)&&!advancedUnlocked)return;
    if(user&&!canPlay(user)){go('profile');return;}
    const submitter=(event.nativeEvent as SubmitEvent).submitter;
    const wantsTransfer=submitter?.getAttribute('value')==='transfer-cafe-trial';
    const draft=wantsTransfer&&selectedJob.id==='cafe'&&!hasCafe?trialDraft:null;
    if(wantsTransfer&&!draft){setFailure('Пробный ход не найден или в аккаунте уже есть кофейня.');return;}
    actionBusy.current=true;setPosting(true);setFailure('');
    try {
      const payload={trackId:trackForJob(selectedJob),profile:{...avatar,profession:selectedJob.professionId,campaign:selectedJob.id},...(draft?{demoChoice:draft.choice}:{})};
      const created=getWorld(await api<World|{world:World}>('/worlds','POST',payload));
      setWorlds(ws=>{
        const current=ws.find(w=>w.id===created.id);
        return current&&current.version>created.version?ws:[created,...ws.filter(w=>w.id!==created.id)];
      });
      setWorldId(created.id);go('world');
      if(draft){
        forgetCafeTrial(draft.localId);
        setTrialDraft(previous=>previous?.localId===draft.localId?null:previous);
        setFeedback('Пробная неделя сохранена. Итог пересчитан на сервере.');
      }else if(isCafeWorld(created))open('owner');
    }catch(error){
      setFailure(errorText(error));
      if(user&&error instanceof ApiError&&error.code==='GAME_RESTRICTED')void refreshRestriction(user.id);
      if(draft&&error instanceof ApiError&&error.status===409){
        try{setWorlds(getWorlds(await api<World[]|{worlds:World[]}>('/worlds')));}catch{/* Keep the draft and existing world list. */}
      }
    }finally{actionBusy.current=false;setPosting(false);}
  }
  async function applyDecision(input:Decision|TechDecision|PortfolioDecision):Promise<boolean> {
    if(!world||actionBusy.current)return false;
    if(world.paused){setFailure('Мир на паузе. Возобнови его перед следующим ходом.');return false;}
    actionBusy.current=true;setPosting(true);setFailure('');setTaskGrade(undefined);
    const owner=activeAccount.current;
    primeGameAudio();
    const fingerprint=JSON.stringify([world.id,world.version,input]);
    const isRetry=retry.current?.fingerprint===fingerprint;
    const key=isRetry ? retry.current!.key : controllerKey();
    retry.current={fingerprint,key};
    try {
      if(!navigator.onLine&&user){
        await queueOfflineTurn({owner:user.id,worldId:world.id,
          worldName:titleOf(world),
          expectedVersion:world.version,idempotencyKey:key,decision:input});
        setModal(null);
        setFeedback('Ход сохранён на этом устройстве. После подключения отправь его из «Локальных ходов». Мир пока не изменился.');
        return false;
      }
      const changed=getWorld(await api<World|{world:World}>(`/worlds/${world.id}/advance`,'POST',{decision:input,expectedVersion:world.version,idempotencyKey:key}));
      let latestWorld=changed;
      if(isRetry) {
        try {
          const fresh=getWorld(await api<World|{world:World}>(`/worlds/${world.id}`));
          if(fresh.version>latestWorld.version) latestWorld=fresh;
        } catch { /* The confirmed action remains useful if resync is unavailable. */ }
      }
      setWorlds(ws=>ws.map(w=>w.id===latestWorld.id && w.version<=latestWorld.version ? latestWorld : w));setWorldId(changed.id);setModal(null);setScreen('world');
      setFeedback(latestWorld.version>changed.version ? 'Ход подтверждён. Показано более новое состояние мира.' : (isCafeWorld(changed)?changed.state.history?.[0]?.title||'Неделя завершена.':'Решение применено.'));
      retry.current=null;
      if(activeAccount.current===owner&&changed.version===world.version+1)playTurnCue(world,changed);
      window.setTimeout(()=>live.current?.focus(),0);
      return true;
    } catch(e){
      if(user&&e instanceof ApiError&&e.code==='GAME_RESTRICTED')void refreshRestriction(user.id);
      if(e instanceof ApiError && e.status===409) {
        try {
          const fresh=getWorlds(await api<World[]|{worlds:World[]}>('/worlds'));
          setWorlds(fresh);
          setFailure(e.code==='WORLD_PAUSED'?'Мир поставлен на паузу в другом сеансе. Возобнови его перед следующим ходом.':'Мир уже изменился в другом сеансе. Показано актуальное состояние; проверь выбор перед следующим ходом.');
          retry.current=null;
        } catch {setFailure(errorText(e));}
      } else if(e instanceof ApiError && e.status===422 && e.grade){setTaskGrade(e.grade);retry.current=null;}else setFailure(errorText(e));
      return false;
    } finally {actionBusy.current=false;setPosting(false);}
  }
  async function toggleWorldPause(){
    if(!world||!user||!navigator.onLine||actionBusy.current)return;
    const owner=user.id, nextPaused=!world.paused;
    actionBusy.current=true;setPosting(true);setFailure('');setFeedback('');
    try{
      const next=getWorld(await api<World|{world:World}>(`/worlds/${world.id}/pause`,'PATCH',{paused:nextPaused,expectedVersion:world.version}));
      if(activeAccount.current!==owner)return;
      setWorlds(previous=>previous.map(candidate=>candidate.id===next.id&&candidate.version<=next.version?next:candidate));
      retry.current=null;
      setFeedback(nextPaused?'Мир на паузе. Прогресс сохранён.':'Мир снова открыт. Новый ход ещё не сделан.');
    }catch(error){
      if(activeAccount.current!==owner)return;
      if(error instanceof ApiError&&error.code==='GAME_RESTRICTED')void refreshRestriction(owner);
      if(error instanceof ApiError&&error.status===409){
        try{
          const next=getWorld(await api<World|{world:World}>(`/worlds/${world.id}`));
          if(activeAccount.current!==owner)return;
          setWorlds(previous=>previous.map(candidate=>candidate.id===next.id&&candidate.version<=next.version?next:candidate));
          setFailure('Состояние мира уже изменилось. Проверь его перед повторной попыткой.');
        }catch{if(activeAccount.current===owner)setFailure(errorText(error));}
      }else setFailure(errorText(error));
    }finally{actionBusy.current=false;setPosting(false);}
  }
  function primeGameAudio(){
    if(sound){gameAudio.setEnabled(true);gameAudio.prime();}
  }
  function playTurnCue(prior:World,changed:World){
    const before=audioProgress(prior),after=audioProgress(changed);
    gameAudio.play(chooseGameCue({levelBefore:before.level,levelAfter:after.level,achievementsBefore:before.achievements,achievementsAfter:after.achievements}));
  }
  async function saveSettings(next:{motion:boolean|null;sound:boolean}){
    if(settingsBusy.current)return;
    const owner=user?.id;
    const before={motion:motionChoice,sound};
    setMotionChoice(next.motion);setSound(next.sound);setFailure('');
    gameAudio.setEnabled(next.sound);
    if(next.sound)gameAudio.prime();
    if(!owner)return;
    settingsBusy.current=true;setSettingsPending(true);
    try{
      const saved=await api<{motion:boolean|null;sound:boolean}>('/me/settings','PATCH',next);
      if(activeAccount.current===owner){setMotionChoice(typeof saved.motion==='boolean'?saved.motion:null);setSound(saved.sound===true);}
    }catch(e){
      if(activeAccount.current===owner){setMotionChoice(before.motion);setSound(before.sound);setFailure(errorText(e));}
    }finally{
      settingsBusy.current=false;if(activeAccount.current===owner)setSettingsPending(false);
    }
  }
  function changeZoom(){setZoom(v=>!v);}
  async function fullscreen(){
    try { if(document.fullscreenElement) await document.exitFullscreen();else if(document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();else setFeedback('В этом браузере полноэкранный режим недоступен.');}
    catch{setFeedback('Не удалось открыть полноэкранный режим.');}
  }
  const coach = authoredWorld ? 'Прочитай эпизод и выбери, как продолжить.' : techWorld ? (techWorld.state.status==='active'?'Проверь решение в своей рабочей лаборатории.':'Посмотри итог в журнале проекта.') : state?.status==='won' ? 'Цель достигнута! Посмотри, как изменился мир.' : state ? 'Решение на этой неделе меняет следующую.' : 'Начни в «Зерне» и приведи первых постоянных гостей.';
  const selectedLesson=lessonIndex===null?lesson:lessons[lessonIndex]??lesson;
  const avatarName=world?.profile?.name ?? state?.profile?.name ?? user?.name ?? 'Путешественник';
  const trialTitle=trialDraft&&cafeDemoChoices.find(choice=>choice.id===trialDraft.choice)?.title;
  const worldClosed = !!state && (state.status==='won' || state.status==='completed' || state.status==='lost');
  const errorBlock = failure ? <p className="notice" role="alert">{failure}</p> : null;
  const playButton = user ? <button className="gold-button" onClick={()=>go('professions')}>Выбрать профессию</button> : <button className="gold-button" onClick={()=>authMode('register')}>Начать приключение</button>;

  const actionForm = <form onSubmit={e=>{e.preventDefault();void applyDecision(decision);}}>
    <p>Выбери аудиторию, канал и предложение. Кофейня проживёт одну неделю только после твоего решения.</p>
    <div className="form-grid">
      {([[ 'audience','Аудитория' ],['channel','Канал продвижения'],['offer','Предложение'],['retention','Удержание'],['strategy','Стратегия']] as const).map(([key,label])=><label className="form-field" key={key}>{label}<select value={decision[key]} onChange={e=>setDecision(d=>({...d,[key]:e.target.value}))}>{options[key].map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>)}
      <label className="form-field">Рекламный бюджет, ₽<input type="number" min={0} max={Math.max(0,Math.min(state?.adLimit??state?.budget??0,50000))} step={1} required value={decision.budget} onChange={e=>setDecision(d=>({...d,budget:Number(e.target.value)}))}/></label>
    </div>
    {decision.strategy==='experiment' && <p>В этом тесте бюджет делится поровну между двумя предложениями. Вариант B: <strong>{decision.offer==='combo'?'Авторский кофе и сервис':'Кофе + выпечка по одной цене'}</strong>. Канал и аудитория одинаковые.</p>}
    <p>Доступно на рекламу: <strong>{money(state?.budget)}</strong>. Лимит на эту неделю: <strong>{money(Math.min(state?.adLimit??state?.budget??0,50000))}</strong>.</p>
    {state && state.history.length>0 && <details><summary>Сравнить проведённые кампании</summary><CampaignHistory world={cafeWorld!}/></details>}
    <button className="gold-button" type="submit" disabled={posting || worldClosed || world?.paused || !!restrictionUntil}>{posting?'Считаем последствия…':'Запустить игровую неделю'}</button>
  </form>;
  const dialogTitle = modal && ({owner:lesson.npc,mentor:'Кот-наставник',district:'Карта района',finances:'Касса · финансы',audience:'Посетители кофейни',sign:'Вывеска и позиционирование',ads:'Рекламный кабинет',auth:mode==='login'?'Вход в SkillTools':'Создать аккаунт',email:({forgot:'Восстановление пароля',resend:'Подтверждение почты',verify:'Подтвердить адрес',reset:'Новый пароль','change-request':'Сменить адрес почты','change-email':'Подтвердить смену почты'})[emailMode]}[modal]);
  if(publicPortfolioSlug)return <div className="app-shell"><Suspense fallback={<p aria-busy="true">Загружаем учебное портфолио…</p>}><PublicPortfolio api={api} slug={publicPortfolioSlug} onClose={closePublicPortfolio}/></Suspense></div>;
  return <div className="app-shell" data-motion={motion ? 'on' : 'off'}>
    <header className="topbar">
      <button className="brand" onClick={()=>go('world')} aria-label="SkillTools, мой мир"><span className="brand-icon" aria-hidden="true"><BrandMark/></span><span><b>SkillTools</b><small>ОСВАИВАЙ ПРОФЕССИИ</small></span></button>
      <nav className="nav" aria-label="Главная навигация">{([['world','⚔ Мой мир'],['professions','✦ Профессии'],['community','▣ Сценарии'],['library','▤ Библиотека'],['profile','♙ Профиль'],['pro','♛ Pro'],['settings','⚙']] as [Screen,string][]).map(([id,label])=><button key={id} onClick={()=>go(id)} aria-current={screen===id?'page':undefined} aria-label={id==='settings'?'Настройки':undefined}>{label}</button>)}<button onClick={()=>void fullscreen()} aria-label="Полноэкранный режим">⛶</button></nav>
      {!user && <button className="secondary-button sign-in" onClick={()=>authMode('login')}>Войти</button>}
    </header>
    <div className="layout">
      <aside className="sidebar" aria-label="Меню игры">
        <nav className="side-nav">{nav.map(([id,icon,label])=><button key={id} onClick={()=>go(id)} aria-current={screen===id?'page':undefined}><span aria-hidden="true">{icon}</span> {label}</button>)}</nav>
        <div className="hero-id"><span aria-hidden="true">✦</span><b>{avatarName}</b><small>{authoredWorld?'Авторский сценарий':techWorld?guidedTracks[techWorld.state.trackId].title:state?.xp?'Маркетолог':'Новый герой'}</small></div>
        <div className="map-path"><WorldMap onChoose={(id)=>{ go('professions'); setProfession(id);setJob(null);setQuery('');setArea('Все направления'); }}/></div>
      </aside>

      <main className="main-panel" id="main">
        {user&&restrictionUntil&&<section className="panel" aria-label="Ограничение игровых действий"><p role="status" className="notice">Игровые действия временно ограничены до <time dateTime={restrictionUntil}>{new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeStyle:'short'}).format(new Date(restrictionUntil))}</time>. Поддержка остаётся доступна.</p><button className="secondary-button" onClick={()=>go('support')}>Открыть поддержку</button></section>}
        {pending ? <section className="panel" aria-busy="true"><p>Загружаем твой мир…</p></section> : <>
          {!modal && errorBlock}
          {user&&world&&world.state.status==='active'&&(screen==='world'||screen==='tasks')&&<section className="panel" aria-labelledby="world-pause-title">
            <h2 id="world-pause-title">{world.paused?'Мир на паузе':'Управление кампанией'}</h2>
            <p>{world.paused?'Прогресс сохранён. Можно читать материалы и отчёты, но новые ходы доступны только после возобновления.':'Поставь мир на паузу, если хочешь заняться другой кампанией. Уже сохранённый прогресс не изменится.'}</p>
            <button type="button" className="secondary-button" disabled={posting||!online||!!restrictionUntil} onClick={()=>void toggleWorldPause()}>{world.paused?'Возобновить кампанию':'Поставить кампанию на паузу'}</button>
            {(!online||restrictionUntil)&&<p>{online?'Изменение кампании временно недоступно.':'Для изменения статуса нужно подключение к интернету.'}</p>}
            <small>Пауза и возобновление меняют версию мира: старый неотправленный ход потребуется создать заново.</small>
          </section>}
          {!modal&&trialDraft&&(screen==='world'||screen==='professions')&&!(user&&screen==='professions'&&selectedJob?.id==='cafe'&&!hasCafe)&&<section className="panel" aria-label="Сохранённая пробная неделя">
            <h2>Сохранённая пробная неделя</h2><p>{trialTitle}</p>
            {user&&hasCafe?<p>В этом аккаунте уже есть кофейня. Пробный ход не заменит её и не изменит результаты.</p>:<button className="gold-button" onClick={selectCafeForTrial}>Продолжить перенос</button>}{' '}
            <button className="secondary-button" onClick={discardGuestTrial}>Убрать пробный ход</button>
          </section>}
          {!modal && feedback && <div className="feedback" role="status" tabIndex={-1} ref={live}>{feedback}</div>}
          {techWorld && isTechnicalPage(screen) && <Suspense fallback={<section className="panel" aria-busy="true"><p>Загружаем профессиональный мир…</p></section>}><TechWorld key={`${techWorld.id}:${techWorld.state.chapter}`} world={techWorld} paused={!!techWorld.paused} page={screen} posting={posting} motion={motion} grade={taskGrade} advance={applyDecision} onBrowse={()=>go('professions')}/></Suspense>}
          {authoredWorld&&isTechnicalPage(screen)&&<Suspense fallback={<section className="panel" aria-busy="true"><p>Загружаем сценарий…</p></section>}><AuthoredWorld key={`${authoredWorld.id}:${authoredWorld.state.currentNode}:${authoredWorld.state.period}`} world={authoredWorld} page={screen} posting={posting} paused={!!authoredWorld.paused} advance={applyDecision} onBrowse={()=>go('community')}/></Suspense>}
          {screen==='world' && !techWorld && !authoredWorld && <>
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
            {!user&&<>{online&&<Suspense fallback={null}><CafeDemo onKeepTrial={keepGuestTrial}/></Suspense>}<OfflinePractice/><OfflineCafeCampaign/><OfflineWorldPack/></>}
            {latest && <section className="panel results"><div className="panel-heading"><h2>Итоги недели {latest.week}</h2></div><p>{latest.feedback}</p>{latest.visualChanges && <p>{latest.visualChanges}</p>}{latest.competitiveEvent && <p>{latest.competitiveEvent}</p>}{latest.branch in branchHints && <p>{branchHints[latest.branch as keyof typeof branchHints]}</p>}<MetricGrid report={latest} simple/><button className="secondary-button" onClick={()=>open('finances')}>Полный финансовый отчёт</button></section>}
            {state?.forecast && <section className="panel"><h2>Прогноз на 12 недель</h2><p>Ожидаемая прибыль: <strong>{money(state.forecast.totalProfit)}</strong>. Убыточных недель: <strong>{state.forecast.badWeeks}</strong>. Риск: <strong>{({high:'высокий',medium:'средний',low:'низкий'} as Record<string,string>)[state.forecast.risk]}</strong>.</p><details><summary>План по неделям</summary><div className="table-scroll"><table><thead><tr><th>Неделя</th><th>Визиты</th><th>Реклама</th><th>Прибыль</th></tr></thead><tbody>{state.forecast.weeks.map(w=><tr key={w.week}><th scope="row">{w.week}</th><td>{number(w.visits)}</td><td>{money(w.marketing)}</td><td>{money(w.profit)}</td></tr>)}</tbody></table></div></details></section>}
            {world && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">ТЕКУЩАЯ ГЛАВА</p><h2>{lesson.title}</h2></div></div><p>{worldClosed ? state?.status==='won' ? 'Кампания завершена успешно.' : 'Кампания завершена. Итоги доступны в проектах.' : lesson.owner}</p>{!worldClosed && !world?.paused && <button className="gold-button" onClick={()=>open('ads')}>Открыть рекламный кабинет</button>}</section>}
            <section className="panel"><div className="panel-heading"><h2>Главы кофейни</h2></div><ol className="chapter-list">{lessons.map((l,i)=><li className="chapter-row" key={l.title} data-state={i+1<chapter?'passed':i+1===chapter?'current':'locked'}><span aria-hidden="true">{i+1<chapter?'✓':i+1===chapter?'▶':'◇'}</span><div><b>{i+1}. {l.title}</b><small>{l.note}</small></div>{i+1<=chapter && world && <button className="secondary-button" onClick={()=>{open('mentor');setLessonIndex(i);}}>Разбор</button>}</li>)}</ol></section>
          </>}
          {screen==='professions' && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">ГИЛЬДИЯ ПРОФЕССИЙ</p><h1>{selectedJob&&user ? 'Создай своего героя' : selectedProfession ? 'Учебные вакансии' : 'Выбери профессию'}</h1></div></div>
            {!selectedJob&&<p><button className="secondary-button" onClick={()=>go('community')}>Открыть авторские сценарии</button></p>}
            {selectedJob && user ? <form onSubmit={startWorld}>
              <p>Учебная вакансия: <strong>{selectedJob.title}</strong>. {selectedJob.difficulty} уровень. {selectedJob.requirements}.</p>
              <div className="hero-id"><span><HeroPortrait look={avatar} label="Предпросмотр внешности героя" className="st-avatar-large"/></span></div>
              <div className="form-grid">
                <label className="form-field">Имя героя<input required maxLength={40} autoComplete="off" value={avatar.name} onChange={e=>setAvatar(p=>({...p,name:e.target.value}))}/></label>
                {([['appearance','Внешность',['Смуглая','Светлая','Тёмная']],['hair','Причёска',['Короткая','Волнистая','Собранная']],['hairColor','Цвет волос',['Каштановые','Рыжие','Серебристые']],['clothing','Цвет одежды',['Фиолетовый','Синий','Зелёный']],['avatar','Аватар',['Путешественник','Искатель','Следопыт']],['goal','Цель',['Испытать профессию','Развить навыки','Собрать портфолио']],['level','Уровень',['Начинающий','Знаком с основами']]] as const).map(([key,label,values])=><label className="form-field" key={key}>{label}<select value={avatar[key]} onChange={e=>setAvatar(p=>({...p,[key]:e.target.value}))}>{values.map(v=><option key={v}>{v}</option>)}</select></label>)}
              </div>
              {selectedJob.id==='cafe'&&trialDraft&&!hasCafe&&<div className="feedback"><p>Сохранён выбор из пробной недели: <strong>{trialTitle}</strong>.</p><p>Если начнёшь с пробной недели, сервер пересчитает её результат. Другие миры не изменятся.</p></div>}
              <button type="submit" className={selectedJob.id==='cafe'&&trialDraft&&!hasCafe?'secondary-button':'gold-button'} disabled={posting}>{posting?'Создаём мир…':selectedJob.id==='cafe'&&trialDraft&&!hasCafe?'Начать с нуля':'Начать работу'}</button>{' '}
              {selectedJob.id==='cafe'&&trialDraft&&!hasCafe&&<button type="submit" value="transfer-cafe-trial" className="gold-button" disabled={posting}>{posting?'Сохраняем…':'Создать с пробной неделей'}</button>}{' '}
              <button type="button" className="secondary-button" onClick={()=>setJob(null)}>Назад к профессиям</button>
            </form> : selectedProfession ? <>
              <button className="secondary-button" onClick={()=>setProfession(null)}>Все профессии</button>
              <h2>{selectedProfession.title}</h2><p>{selectedProfession.summary}</p>
              <div className="catalog-grid">{jobs.filter(j=>j.professionId===profession).map(j=><article className="job-card" key={j.id}>
                <p className="eyebrow">УЧЕБНАЯ ВАКАНСИЯ</p><h3>{j.title}</h3><p><strong>{j.company}</strong> · {j.difficulty}</p><p>{j.description}</p><p>{j.state}</p><p><strong>Задача мира:</strong> {j.problem}</p>
                <details><summary>Задачи и требования</summary><ul>{j.tasks.map((t:string)=><li key={t}>{t}</li>)}</ul><p>{j.skills.join(', ')}</p><p>{j.requirements}</p></details>
                {jobAvailable(j) ? <>{advancedJobs.has(j.id)&&!advancedUnlocked&&<p className="notice">Откроется после четырёх недель в кофейне «Зерно», когда начнётся пятая глава.</p>}<button className="gold-button" disabled={advancedJobs.has(j.id)&&!advancedUnlocked} onClick={()=>selectJob(j.id)}>Выбрать вакансию</button></> : <p className="notice">Кампания пока недоступна.</p>}
              </article>)}</div>
              {!jobs.some(j=>j.professionId===profession) && <p>Учебные вакансии этого направления ещё не опубликованы.</p>}
            </> : <>
              <div className="form-grid">
                <label className="form-field">Поиск профессии<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Например, маркетолог"/></label>
                <label className="form-field">Направление<select value={area} onChange={e=>setArea(e.target.value)}>{['Все направления',...new Set(professions.map(p=>p.category))].map(a=><option key={a}>{a}</option>)}</select></label>
              </div>
              <label><input type="checkbox" checked={showPlanned} onChange={e=>setShowPlanned(e.target.checked)}/> Показывать также запланированные направления</label>
              <div className="catalog-grid">{professions.filter((p,i)=>(p.available||i<4||showPlanned||query.trim()||area!=='Все направления')&&(area==='Все направления'||area===p.category) && (p.title+' '+p.summary+' '+p.skills.join(' ')).toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru').trim())).map(p=>
                <article className="job-card" key={p.id}><div className="job-icon" aria-hidden="true">{professionIcons[p.id]||'◇'}</div><h2>{p.title}</h2><p>{p.summary}</p><p><strong>Навыки:</strong> {p.skills.join(', ')}</p><p><strong>Мир:</strong> {p.world}</p><p>{p.difficulty} · {p.requirements}</p><p>{p.example}</p>{jobs.some(j=>j.professionId===p.id) ? <button className={p.available?'gold-button':'secondary-button'} onClick={()=>{setProfession(p.id);setJob(null);}}>{p.available?'Выбрать профессию':'Посмотреть будущие вакансии'}</button> : <p>Запланировано</p>}</article>)}</div>
            </>}
            {worlds.length>0&&<div className="panel"><h2>Сохранённые миры</h2>{worlds.map(w=><button className="secondary-button" key={w.id} onClick={()=>{setWorldId(w.id);go('world');}}>{titleOf(w)} · {w.profile?.name ?? 'Герой'} · {periodOf(w)}{w.paused?' · на паузе':''}</button>)}</div>}
          </section>}
          {screen==='community'&&<section className="panel"><div className="panel-heading"><div><p className="eyebrow">ПРОВЕРЕНО РЕДАКЦИЕЙ · УЧЕБНЫЕ СИМУЛЯЦИИ</p><h1>Авторские сценарии</h1></div></div>
            <p>Это опубликованные истории для практики навыков, не вакансии и не работа у реальных работодателей.</p>
            {selectedAuthored&&user?<form onSubmit={startAuthored}><h2>{selectedAuthored.title}</h2><p>Редакция {selectedAuthored.revision} закрепится за этим миром.</p><label className="form-field">Имя героя<input required maxLength={40} value={authoredName} onChange={e=>setAuthoredName(e.target.value)}/></label>
              <button className="gold-button" type="submit" disabled={posting}>Начать сценарий</button>{' '}<button className="secondary-button" type="button" onClick={()=>setSelectedAuthored(null)}>Назад к сценариям</button>
            </form>:publishedPending?<p aria-busy="true">Загружаем опубликованные сценарии…</p>:publishedError?<p className="notice" role="alert">{publishedError}</p>:published.length?
              <div className="catalog-grid">{published.map(c=><article className="job-card" key={campaignRevisionId(c)}><p className="eyebrow">АВТОРСКИЙ СЦЕНАРИЙ</p><h2>{c.title}</h2><p>Редакция {c.revision}{typeof c.episodes==='number'?' · Эпизодов: '+c.episodes:''}</p><button className="gold-button" onClick={()=>selectAuthored(c)}>Выбрать сценарий</button></article>)}</div>
            :<p>Пока нет опубликованных сценариев. Основные профессии доступны в гильдии.</p>}
            {worlds.some(isAuthoredWorld)&&<><h2>Сохранённые авторские миры</h2>{worlds.filter(isAuthoredWorld).map(w=><button className="secondary-button" key={w.id} onClick={()=>{setWorldId(w.id);go('world');}}>{w.state.title} · Редакция {w.state.revision} · {periodOf(w)}{w.paused?' · на паузе':''}</button>)}</>}
          </section>}
          {screen==='tasks' && !techWorld && !authoredWorld && <section className="panel"><h1>Рабочие задачи</h1>{world ? <><h2>{lesson.title}</h2><p>{lesson.owner}</p><button className="secondary-button" onClick={()=>open('mentor')}>Изучить материал</button>{' '}{!worldClosed && !world?.paused && <button className="gold-button" onClick={()=>open('ads')}>Принять решение</button>}</> : <><p>Задачи открываются после выбора учебной вакансии.</p>{playButton}</>}</section>}
          {screen==='library' && <section className="panel"><h1>Библиотека знаний</h1><p>Короткие материалы по профессиям. Их можно открыть в любой момент.</p><h2>Маркетинг</h2>{lessons.map(l=><details key={l.title}><summary>{l.title} · {l.note}</summary><p>{l.lesson}</p><p><strong>Пример:</strong> {l.example}</p></details>)}<h2>Словарь метрик</h2>{glossary.map(item=><details key={item.term}><summary>{item.term} · {item.name}</summary><p><strong>{item.formula}</strong></p><p>{item.meaning}</p></details>)}{Object.entries(guidedTracks).map(([id,t])=><div key={id}><h2>{t.title}</h2>{t.chapters.map(c=><details key={c.id}><summary>{c.title}</summary><p>{c.lesson}</p><p><strong>Навыки:</strong> {c.skills.join(', ')}</p></details>)}</div>)}</section>}
          {screen==='library'&&<Suspense fallback={null}><ReviewLibrary api={api} onPractice={id=>{setRequestedPractice(id);go('skills');}}/></Suspense>}
          {screen==='skills' && !techWorld && !authoredWorld && <section className="panel"><h1>Навыки</h1><p>{state?.week ? 'По отмеченным темам ты уже применял знания на практике.' : 'Примени знания в игре, чтобы здесь появились изученные темы.'}</p><ol className="chapter-list">{lessons.map((l,i)=><li className="chapter-row" key={l.title}><span>{state?.history?.some(h=>h.chapter===i+1)?'✓':'◇'}</span><b>{l.note}</b><button className="secondary-button" onClick={()=>{open('mentor');setLessonIndex(i);}}>Материал</button></li>)}</ol></section>}
          {screen==='skills'&&<Suspense fallback={null}><LearningEvidence worlds={worlds}/><PracticePanel key={user?.id??'guest'} api={api} signedIn={!!user} requestedTaskId={requestedPractice}/><ProWorkshops key={'pro:'+(user?.id??'guest')} api={api} signedIn={!!user} onPlans={()=>go('pro')}/></Suspense>}
          {world&&user&&(screen==='tasks'||screen==='projects')&&<CampaignCheckpoints<World> key={world.id} worldId={world.id} api={api} onRestored={next=>acceptRestored(next,user.id)}/>}
          {user&&canPlay(user)&&(screen==='world'||screen==='tasks'||screen==='projects')&&<OfflineTurns<World> key={user.id} owner={user.id} api={api} onSend={primeGameAudio} onSynced={next=>acceptSynced(next,user.id)}/>}
          {user&&world&&(screen==='world'||screen==='projects')&&<OfflineWorldPack key={user.id+':'+world.id} world={world}/>}
          {screen==='projects' && <Suspense fallback={null}><PortfolioExport worlds={worlds}/>{user&&<PublishedPortfolio key={user.id} api={api} worlds={worlds}/>}</Suspense>}
          {screen==='projects' && !techWorld && !authoredWorld && <section className="panel"><h1>Учебные проекты</h1><p>Здесь собраны решения и результаты в выбранном мире. Это учебный опыт.</p>{state?.history?.length ? state.history.map(r=><details key={r.week}><summary>Неделя {r.week} · {r.title}</summary><p>{r.feedback}</p><MetricGrid report={r}/></details>) : <p>Первый отчёт появится после игровой недели.</p>}</section>}
          {screen==='achievements' && !techWorld && !authoredWorld && <section className="panel"><h1>Достижения</h1><dl className="status-grid"><div><dt>☕ Первая неделя</dt><dd>{state?.week?'Открыто':'Заверши первую неделю'}</dd></div><div><dt>✦ Кофейня растёт</dt><dd>{(state?.stage??0)>1?'Открыто':'Достигни второй стадии кофейни'}</dd></div><div><dt>♛ Дело пошло</dt><dd>{state?.status==='won'?'Открыто':'Успешно заверши кампанию'}</dd></div></dl></section>}
          {screen==='profile' && <section className="panel"><h1>Профиль</h1><p><button className="secondary-button" onClick={()=>go('support')}>Поддержка и уведомления</button></p>{user ? <><p>{user.email}</p>{(emailActions||user.verificationRequired)&&<p>{user.emailVerified?'Адрес подтверждён.':user.verificationRequired?'Подтверди почту, чтобы играть. Письмо отправляется при регистрации.':'Адрес ещё не подтверждён.'} {!user.emailVerified&&emailActions&&<button className="secondary-button" onClick={()=>openEmail('resend')}>Повторить письмо</button>}</p>}{emailActions&&<p><button className="secondary-button" onClick={()=>openEmail('change-request','')}>Сменить адрес почты</button></p>}<p>Герой: <strong>{avatarName}</strong></p><p>Активных миров: {worlds.filter(w=>!w.paused&&w.state.status==='active').length}</p><button className="secondary-button" onClick={()=>void logout()} disabled={posting}>Выйти</button></> : <button className="gold-button" onClick={()=>authMode('login')}>Войти</button>}</section>}
          {screen==='profile'&&user&&<Suspense fallback={null}><AccountSecurity key={user.id} api={api} onSignedOut={handleSignedOut}/></Suspense>}
          {screen==='support'&&<Suspense fallback={<p aria-busy="true">Загружаем поддержку…</p>}><SupportPanel key={user?.id??'guest'} api={api} signedIn={!!user} onSignIn={()=>authMode('login')}/></Suspense>}
          {screen==='pro' && <section className="panel"><p className="eyebrow">ПРОФЕССИОНАЛЬНЫЕ МАСТЕРСКИЕ</p><h1>SkillTools Pro</h1><p>Мастерские открываются бесплатно. Начальные кампании работают так же, как раньше.</p><button className="gold-button" onClick={()=>go('professions')}>Открыть доступные кампании</button></section>}
          {screen==='pro'&&<Suspense fallback={null}><PlanPanel key={user?.id??'guest'} api={api} signedIn={!!user} onSignIn={()=>authMode('login')} onPractice={()=>go('skills')}/></Suspense>}
          {screen==='settings' && <section className="panel"><h1>Настройки</h1><div className="settings-options"><label className="form-field">Игровые анимации<select value={motionChoice===null?'system':motionChoice?'on':'off'} disabled={settingsPending} onChange={e=>void saveSettings({motion:e.target.value==='system'?null:e.target.value==='on',sound})}><option value="system">По настройкам устройства</option><option value="on">Включены</option><option value="off">Выключены</option></select></label><label><input type="checkbox" checked={sound} disabled={settingsPending} onChange={e=>void saveSettings({motion:motionChoice,sound:e.target.checked})}/> Звуки игры</label></div><p>Короткие сигналы после подтверждённого хода, нового уровня или достижения. {user?'Настройки сохраняются в аккаунте.':'Без входа настройки действуют до конца сеанса.'} Системная настройка уменьшенного движения также учитывается.</p><button className="secondary-button" onClick={()=>void fullscreen()}>Переключить полноэкранный режим</button></section>}
          {screen==='settings'&&user&&staff?.accountId===user.id&&<Suspense fallback={<p aria-busy="true">Загружаем инструменты редактора…</p>}><AdminPanel role={staff.role} accountId={user.id} api={api}/></Suspense>}
          {screen==='settings'&&user&&staff?.accountId===user.id&&staff.role==='administrator'&&<Suspense fallback={null}><MarketingConfigPanel key={user.id} api={api}/></Suspense>}
          {screen==='settings'&&user&&staff?.accountId===user.id&&['support','administrator'].includes(staff.role)&&<Suspense fallback={<p aria-busy="true">Загружаем входящие обращения…</p>}><SupportPanel key={'staff:'+user.id} api={api} signedIn mode="staff" staffRole={staff.role}/></Suspense>}
        </>}
      </main>
      <aside className="status-panel" aria-label="Статистика мира">
        <section className="panel player-panel"><div className="hero-id"><span aria-hidden="true"><HeroPortrait look={world?.profile??state?.profile} variant={Math.max(0,['Путешественник','Искатель','Следопыт'].indexOf(world?.profile?.avatar ?? state?.profile?.avatar ?? 'Путешественник'))}/></span><b>{avatarName}</b><small>{state?.xp?'Стажёр':'Новичок'}</small></div>{techWorld ? <><p>Рабочих ходов: {techWorld.state.period}</p><progress className="meter" aria-label="Прогресс кампании" value={techWorld.state.period} max={guidedTracks[techWorld.state.trackId].chapters.length}/></> : <><p>Опыт: {number(authoredWorld?.state.metrics.xp??state?.xp??0)} XP</p><progress className="meter" aria-label="Опыт до следующего уровня" value={(authoredWorld?.state.metrics.xp??state?.xp??0)%100} max="100"/></>}</section>
        <section className="panel mentor-panel"><span aria-hidden="true"><CatPortrait/></span><div><b>Кот-наставник</b><p>{coach}</p></div></section>
        {authoredWorld?<section className="panel"><h2>Состояние мира</h2><p>{authoredWorld.state.title}</p><p>{periodOf(authoredWorld)} · Редакция {authoredWorld.state.revision}</p><button className="secondary-button" onClick={()=>go('tasks')}>Рабочая задача</button></section>:techWorld?<section className="panel"><h2>Состояние мира</h2><p>{guidedTracks[techWorld.state.trackId].company}</p><p>{techWorld.state.status==='active' ? 'Работа продолжается' : 'Кампания завершена'}</p><button className="secondary-button" onClick={()=>go('tasks')}>Рабочие задачи</button></section>:<section className="panel"><h2>Состояние мира</h2><dl className="status-grid"><div><dt>Доверие владельца</dt><dd>{state?.trust ?? 70}/100</dd></div><div><dt>Бюджет рекламы</dt><dd>{money(state?.budget??50000)}</dd></div><div><dt>Гостей в день</dt><dd>{number(state?.visitors??12)}</dd></div><div><dt>Прибыль за неделю</dt><dd>{money(state?.profit)}</dd></div>{state && <><div><dt>Касса</dt><dd>{money(state.cash)}</dd></div><div><dt>Репутация</dt><dd>{state.reputation??0}/100</dd></div></>}<div><dt>Прогресс</dt><dd>{chapter}/6</dd></div></dl></section>}
        <section className="panel"><h2>Твои достижения</h2><div className="award-icons" aria-label="Значки достижений"><span data-unlocked={!!state?.week||!!techWorld?.state.period||!!authoredWorld?.state.period} title="Первая неделя">☕</span><span data-unlocked={(state?.stage??0)>1||(techWorld?.state.period??0)>1} title="Кофейня растёт">✦</span><span data-unlocked={state?.status==='won'||techWorld?.state.status==='complete'||authoredWorld?.state.status==='complete'} title="Дело пошло">♛</span></div></section>
        <section className="panel pro-panel"><h2>♛ SkillTools Pro</h2><p>Бесплатная активация продвинутых мастерских.</p><button className="gold-button" onClick={()=>go('pro')}>Узнать больше</button></section>
      </aside>
    </div>
    <nav className="mobile-nav" aria-label="Мобильная навигация">{([['world','⌂ Мир'],['professions','✦ Карта'],['tasks','⚔ Задачи'],['library','▤ Знания'],['profile','♙ Профиль'],['settings','⚙']] as [Screen,string][]).map(([id,label])=><button key={id} onClick={()=>go(id)} aria-current={screen===id?'page':undefined} aria-label={id==='settings'?'Настройки':undefined}>{label}</button>)}</nav>
    {modal && dialogTitle && <Modal title={dialogTitle} onClose={()=>{setModal(null);setFailure('');setEmailToken('');migrateAfterAuth.current=false;}}>
      {modal==='auth' && <form onSubmit={authenticate}>
        <div className="form-grid"><label className="form-field">Электронная почта<input type="email" autoComplete="email" name="email" required/></label><label className="form-field">Пароль<input type="password" autoComplete={mode==='register'?'new-password':'current-password'} name="password" minLength={8} required/></label></div>
        {mode==='register'&&<p>Пароль должен содержать минимум 8 символов.</p>}{errorBlock}<button type="submit" className="gold-button" disabled={posting}>{posting?'Подожди…':mode==='register'?'Зарегистрироваться':'Войти'}</button>{' '}
        <button type="button" className="secondary-button" onClick={()=>authMode(mode==='register'?'login':'register',migrateAfterAuth.current)}>{mode==='register'?'У меня есть аккаунт':'Новый аккаунт'}</button>
      </form>}
      {modal==='auth'&&providers.length>0&&!(emailMode==='change-email'&&emailToken)&&<div className="scene-controls">{providers.map(p=><button key={p} type="button" className="secondary-button" disabled={posting} onClick={()=>void beginOAuth(p)}>Войти через {providerLabels[p]}</button>)}</div>}
      {modal==='auth'&&mode==='login'&&emailActions&&!(emailMode==='change-email'&&emailToken)&&<p><button className="secondary-button" onClick={()=>openEmail('forgot')}>Забыли пароль?</button>{' '}<button className="secondary-button" onClick={()=>openEmail('resend')}>Подтвердить почту</button></p>}
      {modal==='email' && emailMode==='change-email' && !user && !emailNotice ? <><p>Чтобы подтвердить новый адрес, сначала войди с прежней почтой.</p>{errorBlock}<button className="gold-button" disabled={!emailToken} onClick={authenticateForEmailChange}>Войти с прежней почтой</button></> :
       modal==='email' && (emailNotice ? <><p role="status">{emailNotice}</p>{user?<button className="gold-button" onClick={()=>{setModal(null);go(emailMode==='change-request'||!canPlay(user)?'profile':'professions');}}>Продолжить</button>:<button className="gold-button" onClick={()=>authMode('login')}>Вернуться ко входу</button>}</> :
        <form onSubmit={submitEmail}>
          {emailMode==='forgot'||emailMode==='resend'?<label className="form-field">Электронная почта<input type="email" autoComplete="email" required value={emailValue} onChange={e=>setEmailValue(e.target.value)}/></label>
           :emailMode==='change-request'?<div className="form-grid"><label className="form-field">Новая электронная почта<input name="newEmail" type="email" autoComplete="email" required/></label><label className="form-field">Текущий пароль<input name="currentPassword" type="password" autoComplete="current-password" minLength={8} required/></label></div>
           :emailMode==='reset'?<div className="form-grid"><label className="form-field">Новый пароль<input name="newPassword" type="password" autoComplete="new-password" minLength={8} required/></label><label className="form-field">Повтори пароль<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required/></label></div>
           :<p>{emailMode==='change-email'?'Подтверди смену адреса. Все текущие сеансы завершатся.':'Подтверди адрес, указанный при регистрации.'}</p>}
          {errorBlock}
          <button type="submit" className="gold-button" disabled={posting||(consumesEmailToken(emailMode)&&!emailToken)}>{posting?'Подожди…':emailMode==='verify'?'Подтвердить адрес':emailMode==='reset'?'Сохранить новый пароль':emailMode==='change-email'?'Подтвердить смену адреса':'Запросить письмо'}</button>{' '}
          <button type="button" className="secondary-button" onClick={()=>authMode('login')}>Вернуться ко входу</button>
        </form>)}
      {modal==='owner' && <><p className="eyebrow">{lesson.title}</p><p>{lesson.owner}</p><button className="gold-button" onClick={()=>open('mentor')}>Поговорить с наставником</button></>}
      {modal==='mentor' && <><p className="eyebrow">{selectedLesson.note}</p><p>{selectedLesson.lesson}</p><p><strong>Пример:</strong> {selectedLesson.example}</p><p><strong>Задача:</strong> {selectedLesson.objective}</p><details><summary>Подсказки</summary><ul>{selectedLesson.hints.map(h=><li key={h}>{h}</li>)}</ul></details>{world&&<button className="gold-button" onClick={()=>open(chapter===1?'district':'ads')}>{chapter===1?'Изучить район':'Применить в кофейне'}</button>}</>}
      {modal==='district' && <><div className="catalog-grid">{district.map(d=><article className="job-card" key={d.id}><h3>{d.name}</h3><p>{d.profile}</p><p>{d.traffic}. Средний чек: {money(d.averageCheck)}.</p><p><strong>Предложение:</strong> {d.bestOffer}</p><p>{d.notes}</p></article>)}</div><button className="gold-button" onClick={()=>open('ads')} disabled={worldClosed}>Составить кампанию</button></>}
      {modal==='finances' && <>{latest?<><p>Неделя {latest.week} · {latest.title}</p><MetricGrid report={latest}/></>:<p>Пока нет отчётов. Стартовый чек {money(state?.config?.averageCheck??450)}, валовая маржа {percent(state?.config?.grossMargin??.6)}. Запусти первую неделю, чтобы увидеть доходы и расходы.</p>}</>}
      {modal==='audience' && <><p>Сейчас: <strong>{number(state?.visitors)}</strong> гостей в день.{latest&&<> Повторные визиты за неделю: <strong>{number(latest.metrics.returning)}</strong>.</>}</p><button className="secondary-button" onClick={()=>open('district')}>Изучить сегменты</button></>}
      {modal==='sign' && <><p>Позиционирование помогает клиенту понять, почему выбрать именно твою кофейню. Попробуй комбо для студентов или авторский кофе для жителей района.</p><button className="secondary-button" onClick={()=>open('ads')} disabled={worldClosed}>Выбрать предложение</button></>}
      {modal==='ads' && <><div className="scene-controls" role="group" aria-label="Режим рекламного кабинета">
        <button type="button" className="secondary-button" aria-pressed={adMode==='single'} onClick={()=>{setAdMode('single');setFailure('');}}>Одна кампания</button>
        <button type="button" className="secondary-button" aria-pressed={adMode==='portfolio'} onClick={()=>{setAdMode('portfolio');setFailure('');}}>Несколько кампаний</button>
      </div>
      {errorBlock}
      <div hidden={adMode!=='single'}>{actionForm}</div>
      {state&&world&&<div hidden={adMode!=='portfolio'}><Suspense fallback={<p aria-busy="true">Открываем список кампаний…</p>}>
        <AdPortfolio key={world.id} budget={Math.max(0,Math.min(state.adLimit??state.budget,state.budget,50000))} paused={!!world.paused} disabled={worldClosed||!!restrictionUntil} pending={posting}
          committed={isPortfolioDecision(recentPortfolio?.decision)?recentPortfolio.decision:undefined}
          results={recentPortfolio?.metrics.campaigns} delayedResults={recentPortfolio?.metrics.delayedSeoCampaigns} onSubmit={applyDecision}/>
      </Suspense></div>}
      </>}
    </Modal>}
  </div>;
}
