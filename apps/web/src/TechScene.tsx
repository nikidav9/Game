import {useId} from 'react';
import './TechScene.css';

export type TechSceneTarget='brief'|'data'|'help';
type Profession='python'|'javascript'|'sql';
type Props={profession:Profession;metrics?:Record<string,unknown>;onInteract?:(id:TechSceneTarget)=>void;reducedMotion?:boolean};
const tracks={
 python:{title:'Первый стартап',zone:'ИНЖЕНЕРНАЯ МАСТЕРСКАЯ',light:'#85cef5',back:'#1e3854',labels:['Тимлид','Панель проекта','Наставник']},
 javascript:{title:'Веб-студия',zone:'ВИТРИНА МАГАЗИНА',light:'#ed9aba',back:'#483355',labels:['Клиент','Витрина магазина','Наставник']},
 sql:{title:'Компания в кризисе',zone:'АНАЛИТИЧЕСКИЙ ЦЕНТР',light:'#8ae2c1',back:'#223f48',labels:['Руководитель','Панель данных','Наставник']},
} as const;
const actionIds=['brief','data','help'] as const;
const format=(n:number)=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(n);
function metric(m:Record<string,unknown>,key:string,fallback:number=0){const v=m[key];return typeof v==='number'&&Number.isFinite(v)?v:fallback}
function clamp(n:number,min:number,max:number){return Math.min(max,Math.max(min,n))}
function Person({x,y,coat='#6354b4',hair='#493147'}:{x:number;y:number;coat?:string;hair?:string}){
 return <g transform={`translate(${x} ${y})`}>
  <path d="M-8-2H8V1H-8Z" fill="#14142b" opacity=".8"/>
  <path d="M-5-13H5v4h2v5H4v-3H3v7H0v-4h-1v4h-3v-7H-5v3h-2v-5h2Z" fill={coat}/>
  <path d="M-5-22h3v-2h6v2h2v9H4v2h-7v-2h-2Z" fill="#dda982"/>
  <path d="M-5-22h2v-2h7v2h2v3H3v-2H0v3H-3v3h-2Z" fill={hair}/>
  <path d="M-1-18h1v2h-1zm5 0h1v2H4z" fill="#251d34"/>
 </g>;
}
function Terminal({x,y,color='#9bd5de',w=17}:{x:number;y:number;color?:string;w?:number}){
 return <g transform={`translate(${x} ${y})`}>
  <rect x={-2} y={-2} width={w+4} height="15" rx="1" fill="#17172d"/>
  <rect width={w} height="10" fill="#354660"/><path d={`M2 3h${Math.max(3,Math.floor(w*.4))}v1H2zm0 3h${Math.max(4,Math.floor(w*.6))}v1H2z`} fill={color}/>
  <path d={`M${Math.floor(w/2)-1} 11h3v4h4v1h-10v-1h3z`} fill="#756581"/>
 </g>;
}

export default function TechScene({profession,metrics={},onInteract,reducedMotion=false}:Props){
 const gradient=useId();const cfg=tracks[profession];
 const py=profession==='python',js=profession==='javascript';
 const title=cfg.title;
 const defects=metric(metrics,'defects',py?29:23);
 const confidence=metric(metrics,'confidence',40);
 const glow=py?(metrics.rolledBack===true?'#ff8b89':defects<=6?'#9bf3aa':'#f3c477'):js?(defects<=10?'#a6efb0':'#f2bd78'):confidence>=65?'#99edbb':'#f2bc7c';
 const mobile=metric(metrics,'mobileCheckout'),desktop=metric(metrics,'desktopCheckout');
 const activity=py?clamp(Math.round(metric(metrics,'users',46)/20),1,6):clamp(Math.round((mobile+desktop)/12),1,6);
 const indicators=py?
  [{label:'Пользователи',value:format(metric(metrics,'users',46))},{label:'Очередь',value:format(metric(metrics,'queue',34))},{label:'Задержка',value:format(metric(metrics,'latencyMs'))+' мс'}]:
  js?[{label:'Заказы с телефона',value:format(mobile)},{label:'Заказы с ПК',value:format(desktop)},{label:'Обращения',value:format(metric(metrics,'manualTickets',25))}]:
  [{label:'Уверенность',value:format(confidence)+'%'},{label:'Вклад в прибыль',value:format(metric(metrics,'contribution'))+' ₽'},{label:'Возвраты',value:format(metric(metrics,'returnedUnits'))}];
 return <figure className={'tech-scene tech-'+profession+(reducedMotion?' tech-still':'')} aria-label={`Игровая сцена: ${title}`}>
  <div className="tech-scene-view">
   <p className="tech-scene-location"><span aria-hidden="true">✦</span> {cfg.zone}</p>
   <svg viewBox="0 0 240 118" shapeRendering="crispEdges" aria-hidden="true">
    <defs><linearGradient id={gradient} x1="0%" y1="0%" x2="0%" y2="100%"><stop stopColor="#161733"/><stop offset="1" stopColor={cfg.back}/></linearGradient></defs>
    <path d="M0 0H240V118H0Z" fill={`url(#${gradient})`}/>
    <path d="M0 79L240 69V118H0Z" fill="#242b46"/><path d="M0 103h240v1H0zm20-13h56v1H20zm139 22h71v1h-71z" fill="#59607d"/>
    <path d="M10 60L39 35H196L230 57V86L194 104H36L10 87Z" fill="#12152d"/>
    <path d="M14 85L39 66H196L226 82L194 98H41Z" fill="#514059"/>
    <path d="M14 56L40 34H195L227 55V83L196 67H42L14 86Z" fill={cfg.back}/>
    <path d="M14 56L41 34V67L14 86Z" fill="#3c3a58"/><path d="M195 34L227 55V83L195 68Z" fill="#242a45"/>
    <path d="M14 54L41 32H195L227 53V57L195 36H42L14 58Z" fill="#85708a"/>
    <path d="M18 28h3v2h-3zm16-11h1v5h-1zm-2 2h5v1h-5zm179 5h1v5h-1zm-2 2h5v1h-5z" fill={cfg.light}/>
    {py&&<g>
      <path d="M45 42h56v30H45z" fill="#151c32"/><path d="M47 44h52v5H47z" fill="#596583"/>
      {[0,1,2].map(i=><g key={i} transform={`translate(${49+i*17} 51)`}><path d="M0 0h15v19H0z" fill="#2f4664"/><path d="M2 2h11v4H2zm0 6h11v4H2zm0 6h11v3H2z" fill="#15233b"/><path className="tech-signal" d="M3 3h2v2H3zm0 6h2v2H3zm0 6h2v1H3z" fill={i*8<defects?glow:'#91e7b5'} /></g>)}
      <path d="M141 63h46l12 6h-46z" fill="#736b87"/><path d="M141 63l12 6h46v7h-46l-12-5z" fill="#403952"/>
      <Terminal x={155} y={52} color={glow}/><Terminal x={176} y={51} color={cfg.light} w={13}/>
      <path d="M44 86h60v3H44z" fill="#26263f"/><path d={`M44 86h${clamp(metric(metrics,'queue',34),1,60)}v3H44z`} fill={glow}/>
      {Array.from({length:activity},(_,i)=><Person key={i} x={79+12*i} y={93+(i%2)*4} coat={i%2?'#5177ac':'#6653a5'}/>)}
    </g>}
    {js&&<g>
      <path d="M52 44h127v27H52z" fill="#30233f"/><path d="M53 40h127v9H53z" fill="#cf7d9e"/>
      {[52,69,86,103,120,137,154,171].map(x=><path key={x} d={`M${x} 40h8v9h-8z`} fill="#f3bd8f"/>)}
      <path d="M57 53h29v14H57zm34 0h36v14H91zm41 0h43v14h-43z" fill="#5c4f7e"/>
      <path d="M59 55h25v10H59zm35 0h30v10H94zm41 0h37v10h-37z" fill="#21223f"/>
      {[0,1,2,3].map(i=><path key={i} d={`M${140+7*i} ${61-i}h5v${4+i}h-5Z`} fill={i*5<desktop?'#e98ba3':'#654f76'}/>)}
      <path d="M104 57h11v6h-11z" fill={mobile>12?'#8ae5b4':'#eeb682'}/>
      <path d="M64 60h14v4H64zm-2-2h18v2H62z" fill="#d381a8"/>
      <path d="M121 71h39l9 5h-39z" fill="#a57692"/><path d="M121 71l9 5h39v6h-39l-9-5z" fill="#5a4266"/>
      <Terminal x={137} y={64} color={glow} w={14}/>
      {Array.from({length:activity},(_,i)=><Person key={i} x={68+14*i} y={91+(i%2)*6} coat={i%2?'#637ac0':'#ad668a'}/>)}
    </g>}
    {profession==='sql'&&<g>
      <path d="M47 40h127v32H47z" fill="#17283c"/><path d="M50 43h121v26H50z" fill="#315263"/>
      <path d="M55 47h46v17H55zm51 0h60v17h-60z" fill="#203849"/>
      <path d="M57 54h40v1H57zm0 5h40v1H57zm0 4h40v1H57z" fill="#496d77"/>
      {[0,1,2,3,4,5].map(i=>{
       const base=metric(metrics,'contribution');
       const height=clamp(Math.round(Math.abs(base)/(2200+330*i)+(3*i)%9),2,17);
       return <path key={i} d={`M${110+9*i} ${64-height}h6v${height}h-6z`} fill={base<0?'#ec9aa1':glow}/>;
      })}
      <path d={`M58 62l7-5 7 3 6-5 9 2 9-${clamp(Math.round(confidence/13),1,8)}`} fill="none" stroke={glow}/>
      <path d="M92 76h72l10 6h-72z" fill="#6c7588"/><path d="M92 76l10 6h72v6h-72l-10-6z" fill="#42516b"/>
      <Terminal x={111} y={69} color={cfg.light}/><Terminal x={140} y={67} color={glow}/>
      {metrics.assortment!=='unchanged'&&typeof metrics.assortment==='string'&&<path d="M55 75h17v13H55zm5-5h7v7h-7z" fill={glow}/>}
    </g>}
    <Person x={51} y={91} coat={py?'#8975c1':js?'#c16f8a':'#588d93'} hair="#57445c"/>
    <g transform="translate(193 94)"><path d="M-6-7v-8h3v4h6v-4h3v8h-2v4h5v3h-14v-3h2v-4Z" fill="#e3935b"/><path d="M-4-7h9v3h-9z" fill="#ffe5b6"/><path d="M-3-9h2v2h-2zm5 0h2v2H2z" fill="#2c2340"/><path d="M7-5h4v2H9v2H7Z" fill="#e3935b"/></g>
    <path className="tech-signal" d="M206 45h5v5h-5zm-171 2h4v5h-4z" fill={glow}/>
   </svg>
   {onInteract&&actionIds.map((id,i)=><button type="button" className={'tech-hotspot tech-point-'+id} key={id} onClick={()=>onInteract(id)} aria-label={cfg.labels[i]} title={cfg.labels[i]}><span aria-hidden="true">{i===0?'✦':i===1?'▣':'?'}</span><span className="tech-hotspot-label" aria-hidden="true">{cfg.labels[i]}</span></button>)}
  </div>
  <figcaption className="tech-scene-stats">{indicators.map(({label,value})=><span key={label}><small>{label}</small><strong>{value}</strong></span>)}</figcaption>
 </figure>;
}
