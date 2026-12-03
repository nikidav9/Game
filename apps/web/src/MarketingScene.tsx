import {useId} from 'react';
import './MarketingScene.css';

export type MarketingSceneTarget='brief'|'data'|'help';
export type MarketingSceneId='agency'|'online-school'|'store'|'mobile-app'|'b2b';
type Props={campaign:MarketingSceneId;metrics?:Record<string,unknown>;onInteract?:(id:MarketingSceneTarget)=>void;reducedMotion?:boolean};
const campaigns={
 agency:{title:'Рекламное агентство',zone:'МЕДИАШТАБ',night:'#392544',light:'#e5a5ef',labels:['Менеджер проекта','Отчёт клиента','Наставник']},
 'online-school':{title:'Онлайн-школа',zone:'УЧЕБНАЯ АУДИТОРИЯ',night:'#233f53',light:'#a8d7f0',labels:['Куратор курса','Поток учеников','Наставник']},
 store:{title:'Интернет-магазин',zone:'СКЛАД И ВИТРИНА',night:'#473748',light:'#f1ba89',labels:['Управляющий','Зона отгрузки','Наставник']},
 'mobile-app':{title:'Мобильное приложение',zone:'СТУДИЯ ПРИЛОЖЕНИЯ',night:'#2b345d',light:'#a5a9ed',labels:['Владелец продукта','Экран удержания','Наставник']},
 b2b:{title:'B2B-компания',zone:'ПЕРЕГОВОРНАЯ',night:'#234046',light:'#a8e4c4',labels:['Директор продаж','Панель сделок','Наставник']}
} as const;
const targets=['brief','data','help'] as const;
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
function read(m:Record<string,unknown>,keys:string[],fallback=0){
 for(const key of keys){const value=m[key];if(typeof value==='number'&&Number.isFinite(value))return value}
 return fallback;
}
function Person({x,y,coat='#6354b4',hair='#493147'}:{x:number;y:number;coat?:string;hair?:string}){
 return <g transform={`translate(${x} ${y})`}>
  <path d="M-8-2H8V1H-8Z" fill="#14142b" opacity=".8"/>
  <path d="M-5-13H5v4h2v5H4v-3H3v7H0v-4h-1v4h-3v-7H-5v3h-2v-5h2Z" fill={coat}/>
  <path d="M-5-22h3v-2h6v2h2v9H4v2h-7v-2h-2Z" fill="#dda982"/>
  <path d="M-5-22h2v-2h7v2h2v3H3v-2H0v3H-3v3h-2Z" fill={hair}/>
  <path d="M-1-18h1v2h-1zm5 0h1v2H4z" fill="#251d34"/>
 </g>;
}
function Parcel({x,y,active}:{x:number;y:number;active:boolean}){
 return <g transform={`translate(${x} ${y})`}><path d="M0 1l8-5 10 5v10l-8 5-10-5z" fill={active?'#ba7661':'#4c4158'}/><path d="M0 1l8-5 10 5-8 5z" fill={active?'#e7b989':'#68536a'}/><path d="M10 6l8-5v10l-8 5z" fill={active?'#935969':'#3e344c'}/><path d="m6-2 10 5-3 2-10-5z" fill={active?'#fff0ae':'#817080'}/></g>
}
const positive='#8ee2a3',neutral='#efbe73',negative='#f0979e';
export default function MarketingScene({campaign,metrics={},onInteract,reducedMotion=false}:Props){
 const gradient=useId(),cfg=campaigns[campaign];
 const agency=campaign==='agency',school=campaign==='online-school',store=campaign==='store',mobile=campaign==='mobile-app';
 const leads=read(metrics,agency||school?['leads']:['qualified']);
 const trust=read(metrics,['trust']);
 const sales=read(metrics,['verifiedSales']);
 const coverage=read(metrics,['coverage']);
 const students=read(metrics,['payments']),capacity=read(metrics,['capacity'],42);
 const orders=read(metrics,['orders']),returns=read(metrics,['returns']),stock=read(metrics,['stock']);
 const subs=read(metrics,['subscriptions']),activated=read(metrics,['activated']);
 const pipeline=read(metrics,['openPipeline']),closed=read(metrics,['totalClosed']),monthlyClosed=read(metrics,['closed']);
 const gain=read(metrics,['profit','contribution']);
 const stages=['d1','d7','d30'].map(key=>{
   const value=metrics[key];return typeof value==='number'&&Number.isFinite(value)?clamp(value*100,0,100):null;
 });
 const glow=agency?(trust>=70?positive:trust<40?negative:neutral):gain>0?positive:gain<0?negative:neutral;
 const count=agency?clamp(Math.round(sales/4),0,7):school?clamp(Math.round(students/Math.max(1,capacity)*8),0,8):
  store?clamp(Math.round(orders/13),0,8):clamp(Math.round(closed/3),0,6);
 const indicators=agency?
  [{label:'Учёт',value:coverage*100,unit:'%'},{label:'Подтверждённые продажи',value:sales},{label:'Доверие',value:trust}]:
  school?[{label:'Заявки',value:leads},{label:'Оплаты',value:students},{label:'Вместимость',value:capacity}]:
  store?[{label:'Заказы',value:orders},{label:'Возвраты',value:returns},{label:'На складе',value:stock}]:
  mobile?[{label:'Подписки',value:subs},{label:'День 7',value:stages[1],unit:'%'},{label:'День 30',value:stages[2],unit:'%'}]:
  [{label:'Сделки в работе',value:pipeline},{label:'Контракты за месяц',value:monthlyClosed},{label:'Всего контрактов',value:closed}];
 const activityPoint=stages.map((value,i)=>value===null?null:([129+20*i,69-Math.round(value/5)] as const));
 const known=activityPoint.filter(p=>p!==null);
 return <figure className={'mk-scene mk-'+campaign+(reducedMotion?' mk-still':'')} aria-label={`Игровая сцена: ${cfg.title}`}>
  <div className="mk-scene-view">
   <p className="mk-scene-location"><span aria-hidden="true">✦</span> {cfg.zone}</p>
   <svg viewBox="0 0 240 120" shapeRendering="crispEdges" aria-hidden="true">
    <defs><linearGradient id={gradient} x1="0%" y1="0%" x2="0%" y2="100%"><stop stopColor="#161733"/><stop offset="1" stopColor={cfg.night}/></linearGradient></defs>
    <rect width="240" height="120" fill={`url(#${gradient})`}/>
    <path d="M0 94h240v26H0z" fill="#1c253e"/><path d="M0 108h240v1H0zm19-9h56v1H19zm142 14h70v1h-70z" fill="#62556e"/>
    <path d="M13 57l27-23h158l29 23v26l-31 20H39L13 85Z" fill="#151a31"/>
    <path d="M15 83l26-18h155l28 17-28 15H39Z" fill="#54425c"/>
    <path d="M15 56l26-20h155l27 19v27l-28-15H41L15 82Z" fill={cfg.night}/>
    <path d="M15 56l26-20v31L15 82z" fill="#41405c"/><path d="M196 37l27 18v27l-27-15z" fill="#303351"/>
    <path d="M14 54l27-20h155l28 19v3l-28-18H42L14 58z" fill="#917686"/>
    <path d="M9 33h3v2H9zm26-14h1v5h-1zm-2 2h5v1h-5zm179 5h1v5h-1zm-2 2h5v1h-5z" fill={cfg.light}/>
    {agency&&<g>
      <path d="M49 44h102v27H49z" fill="#30233f"/><path d="M51 46h98v23H51z" fill="#735478"/>
      <path d="M55 50h47v16H55zm51 0h40v16h-40z" fill="#3c304d"/>
      {[0,1,2,3,4].map(i=>{const h=clamp(Math.round(leads/(10+i*8))+(i%3)*3,1,13);return <path key={i} d={`M${58+8*i} ${65-h}h5v${h}h-5z`} fill={glow}/>})}
      <path d="M109 54h32v1h-32zm0 4h26v1h-26zm0 4h29v1h-29z" fill="#e1abd6"/>
      <path d="M100 77h73l11 6h-73z" fill="#9e6585"/><path d="M100 77l11 6h73v6h-73l-11-6z" fill="#55394f"/>
      {Array.from({length:count},(_,i)=><path key={i} d={`M${112+i*9} 78h5v3h-5z`} fill="#fde2a5"/>)}
      <Person x={170} y={70} coat="#a55eb2"/>
    </g>}
    {school&&<g>
      <path d="M76 44h78v28H76z" fill="#59465c"/><path d="M79 47h72v21H79z" fill="#225056"/>
      <path d="M86 51h42v1H86zm0 4h23v1H86zm0 4h29v1H86z" fill="#95decd"/>
      <path d="M132 53h13v9h-13z" fill={students>=capacity?positive:students>0?neutral:'#5b8380'}/>
      {[0,1,2,3,4,5,6,7].map(i=>{
       const x=70+(i%4)*30, y=82+Math.floor(i/4)*11;
       return <g key={i}>{i<count&&<Person x={x+9} y={y+1} coat={i%2?'#845a9e':'#586daa'}/>}<path d={`M${x} ${y}h17v4h-17z`} fill="#aa776a"/><path d={`M${x+2} ${y+4}v4h2v-4zm11 0v4h2v-4z`} fill="#4a3e50"/></g>;
      })}
    </g>}
    {store&&<g>
      <path d="M48 44h64v27H48z" fill="#6a4b64"/><path d="M53 47h54v6H53zm0 9h54v3H53zm0 8h54v4H53z" fill="#aa796c"/>
      <path d="M59 50h6v5h-6zm14 0h9v5h-9zm19 1h7v4h-7zm-33 9h7v4h-7zm18 0h8v4h-8zm15 0h7v4h-7z" fill="#e3b883"/>
      <path d="M121 61h75v27h-75z" fill="#282c43"/><path d="M122 82h77v11h-77z" fill="#4f526e"/>
      <path d="M129 85h4v3h-4zm11 0h4v3h-4zm11 0h4v3h-4zm11 0h4v3h-4zm11 0h4v3h-4zm11 0h4v3h-4z" fill="#80859a"/>
      <path d="M56 70h48v3H56z" fill="#513d57"/><path d={`M56 70h${clamp(Math.round(stock/4),0,48)}v3H56z`} fill="#e1ae78"/>
      {Array.from({length:8},(_,i)=><Parcel key={i} x={i<4?85+i*24:96+(i-4)*24} y={i<4?74:61} active={i<count}/>)}
    </g>}
    {mobile&&<g>
      <path d="M64 42h35v43H64z" fill="#816d9d"/><path d="M67 45h29v37H67z" fill="#292d52"/><path d="M76 46h10v2H76zm4 32h3v2h-3z" fill="#caa5d2"/>
      <path d="M70 52h22v12H70zm0 15h22v5H70z" fill="#4f4f85"/>
      <path d="M75 55h12v6H75zm0 13h12v2H75z" fill={activated>0?positive:cfg.light}/>
      <path d="M114 44h69v33h-69z" fill="#574777"/><path d="M117 47h63v27h-63z" fill="#252641"/>
      <path d="M124 69h51v1h-51zm0-6h51v1h-51zm0-6h51v1h-51zm0-6h51v1h-51z" fill="#555378"/>
      {known.length>1&&<path d={known.map(([x,y],i)=>(i?'L':'M')+x+' '+y).join(' ')} fill="none" stroke={glow} strokeWidth="2"/>}
      {activityPoint.map((p,i)=>p&&<rect key={i} x={p[0]-2} y={p[1]-2} width="5" height="5" fill="#dfa9df"/>)}
      <Person x={152} y={97} coat="#5c70a9"/><Person x={171} y={98} coat="#895ea4"/>
    </g>}
    {!agency&&!school&&!store&&!mobile&&<g>
      <path d="M64 45h103v24H64z" fill="#567477"/><path d="M68 48h95v17H68z" fill="#243941"/>
      {[0,1,2,3,4,5].map(i=><path key={i} d={`M${73+i*14} 52h10v8h-10z`} fill={i<count?positive:i*5<pipeline?neutral:'#526271'}/>)}
      <path d="M73 80l25-13h56l25 13-27 13H97z" fill="#c68b75"/><path d="M73 80l24 13h55l27-13v5l-27 14H97L73 85z" fill="#683d53"/>
      <path d="M109 75h7v4h-7zm19-3h10v5h-10zm16 4h9v5h-9z" fill="#f3d9b0"/>
      {Array.from({length:Math.min(count,4)},(_,i)=><Person key={i} x={99+i*15} y={95+(i%2)*3} coat={i%2?'#58778e':'#855779'}/>)}
    </g>}
    <Person x={44} y={91} coat={agency?'#a56eb0':school?'#507e9d':store?'#9c785a':mobile?'#667cc1':'#5d927e'} hair="#57445c"/>
    <g transform="translate(201 93)"><path d="M-6-7v-8h3v4h6v-4h3v8h-2v4h5v3h-14v-3h2v-4Z" fill="#e3935b"/><path d="M-4-7h9v3h-9z" fill="#ffe5b6"/><path d="M-3-9h2v2h-2zm5 0h2v2H2z" fill="#2c2340"/><path d="M7-5h4v2H9v2H7Z" fill="#e3935b"/></g>
    <path className="mk-light" d="M209 48h5v5h-5zm-176 4h4v5h-4z" fill={glow}/>
   </svg>
   {onInteract&&targets.map((id,i)=><button type="button" className={'mk-hotspot mk-point-'+id} key={id} onClick={()=>onInteract(id)} aria-label={cfg.labels[i]} title={cfg.labels[i]}><span aria-hidden="true">{i===0?'✦':i===1?'▣':'?'}</span><span className="mk-hotspot-label" aria-hidden="true">{cfg.labels[i]}</span></button>)}
  </div>
  <figcaption className="mk-scene-stats">{indicators.map(({label,value,unit})=><span key={label}><small>{label}</small><strong>{value===null?'—':number.format(value)+(unit??'')}</strong></span>)}</figcaption>
 </figure>;
}
