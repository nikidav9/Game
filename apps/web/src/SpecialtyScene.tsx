import {useId} from 'react';
import './SpecialtyScene.css';

export type SpecialtySceneId='uxui'|'devops'|'product-manager'|'founder'|'security';
export type SpecialtySceneTarget='brief'|'data'|'help';
type Props={campaign:SpecialtySceneId;metrics?:Record<string,unknown>;onInteract?:(id:SpecialtySceneTarget)=>void;reducedMotion?:boolean};
const scenes={
 uxui:{title:'Дизайн-студия «Штрих»',zone:'МАКЕТНАЯ',sky:'#50335a',light:'#ebadce',labels:['Клиент студии','Доска прототипов','Наставник']},
 devops:{title:'Сервис «Маяк»',zone:'ОПЕРАТОРСКАЯ',sky:'#233d54',light:'#add9f1',labels:['Дежурный инженер','Панель состояния сервиса','Наставник']},
 'product-manager':{title:'Платформа «Горизонт»',zone:'ПРОДУКТОВАЯ КОМНАТА',sky:'#3b345d',light:'#c5a5f2',labels:['Команда продукта','Доска продукта','Наставник']},
 founder:{title:'Мастерская «Тёплый круг»',zone:'МАСТЕРСКАЯ КОМПАНИИ',sky:'#4b3948',light:'#f7c596',labels:['Партнёр','Заказы и касса','Наставник']},
 security:{title:'Команда «Защита»',zone:'УЧЕБНЫЙ ЦЕНТР МОНИТОРИНГА',sky:'#21454a',light:'#a8e7cb',labels:['Аналитик защиты','Сводка учебных сигналов','Наставник']},
} as const;
const actionIds=['brief','data','help'] as const;
const colors={good:'#86e4a8',warn:'#fabc82',poor:'#f397a3',dim:'#4d546e'};
const percentFmt=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
const nFmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const clamp=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v));
const read=(metrics:Record<string,unknown>,...keys:string[])=>{
 for(const key of keys){const value=metrics[key];if(typeof value==='number'&&Number.isFinite(value))return value}
 return null;
};
function print(value:number|null,unit?:'%'|' ₽'|' мс'|' мин'){
 if(value===null)return '—';
 return unit==='%'?percentFmt.format(value):nFmt.format(value)+(unit??'');
}
type Measure={label:string;value:number|null;unit?:'%'|' ₽'|' мс'|' мин'};
function statusColor(score:number,warning:number,good:number){return score>=good?colors.good:score>=warning?colors.warn:colors.poor}
function Person({x,y,coat='#735aa7'}:{x:number;y:number;coat?:string}){
 return <g transform={`translate(${x} ${y})`}>
  <path d="M-8-2H8V1H-8Z" fill="#14142b" opacity=".8"/>
  <path d="M-5-13H5v4h2v5H4v-3H3v7H0v-4h-1v4h-3v-7H-5v3h-2v-5h2Z" fill={coat}/>
  <path d="M-5-22h3v-2h6v2h2v9H4v2h-7v-2h-2Z" fill="#dda982"/>
  <path d="M-5-22h2v-2h7v2h2v3H3v-2H0v3H-3v3h-2Z" fill="#56384e"/>
  <path d="M-1-18h1v2h-1zm5 0h1v2H4z" fill="#251d34"/>
 </g>;
}
function Gauge({x,y,width=42,value,color}:{x:number;y:number;width?:number;value:number;color:string}){
 const size=Math.round(clamp(value,0,1)*width);
 return <g transform={`translate(${x} ${y})`}><rect width={width} height="4" fill="#252641"/>{size>0&&<rect width={size} height="4" fill={color}/>}</g>;
}
function Shelf({x,y,count}:{x:number;y:number;count:number}){
 return <g transform={`translate(${x} ${y})`}>
  <path d="M0 0h57v38H0zM5 4v30h47V4z" fill="#7c5c6e" fillRule="evenodd"/>
  <path d="M5 11h47v2H5zm0 10h47v2H5zm0 10h47v2H5z" fill="#997577"/>
  {Array.from({length:12},(_,i)=><path key={i} d={`M${9+i%4*10} ${5+Math.floor(i/4)*10}h7v6h-7z`} fill={i<count?(i%2?'#e7ab73':'#c38479'):'#483952'}/>)}
 </g>;
}
function Panel({x,y,width,height}:{x:number;y:number;width:number;height:number}){
 return <g transform={`translate(${x} ${y})`}><rect width={width} height={height} fill="#806b93"/><rect x="3" y="3" width={width-6} height={height-6} fill="#252941"/></g>;
}
export default function SpecialtyScene({campaign,metrics={},onInteract,reducedMotion=false}:Props){
 const gradient=useId(),cfg=scenes[campaign];
 const design=campaign==='uxui',ops=campaign==='devops',product=campaign==='product-manager',founder=campaign==='founder';
 const metric=(key:string)=>read(metrics,key);
 const pct=(key:string)=>{const value=metric(key);return value===null?null:value/100};
 const task=pct('completion'),accessibility=pct('accessibility');
 const avail=metric('availability'),errorRate=metric('errorRate'),latency=metric('latencyMs'),queue=metric('queueDepth');
 const activation=pct('activation'),retained=pct('retention'),confidence=pct('confidence');
 const orders=metric('orders'),capacity=metric('capacity'),cash=metric('cash'),margin=pct('margin'),reliability=pct('reliability');
 const utilization=capacity&&capacity>0?(orders??0)/capacity:0;
 const alerts=metric('unresolvedAlerts'),exposure=metric('exposure'),coverage=metric('managedCoverage'),auth=metric('strongAuthCoverage');
 const indicators:Measure[]=design?
  [{label:'Успех задания',value:task,unit:'%'},{label:'Доступность',value:accessibility,unit:'%'},{label:'Принятые заказы',value:orders}]:
  ops?[{label:'Доступность сервиса',value:avail,unit:'%'},{label:'Ошибки',value:errorRate,unit:'%'},{label:'Задержка p95',value:latency,unit:' мс'}]:
  product?[{label:'Активация',value:activation,unit:'%'},{label:'Удержание D7',value:retained,unit:'%'},{label:'Качество доказательств',value:confidence,unit:'%'}]:
  founder?[{label:'Заказы',value:orders},{label:'Маржа',value:margin,unit:'%'},{label:'Деньги в кассе',value:cash,unit:' ₽'}]:
  [{label:'Необработанные сигналы',value:alerts},{label:'Ресурсы учтены',value:coverage,unit:'%'},{label:'Остаточный риск',value:exposure}];
 const designColor=statusColor(Math.min(task??0,(accessibility??0)/.92*.8),.6,.8);
 const opsColor=statusColor(avail??0,.98,.996);
 const productColor=statusColor(activation??0,.25,.36);
 const founderColor=statusColor(margin??0,0,.1);
 const securityColor=statusColor(100-(exposure??100),45,67);
 const lamps=design?designColor:ops?opsColor:product?productColor:founder?founderColor:securityColor;
 return <figure className={'specialty-scene specialty-'+campaign+(reducedMotion?' specialty-still':'')} aria-label={`Игровая сцена: ${cfg.title}`}>
  <div className="specialty-view">
   <p className="specialty-location"><span aria-hidden="true">✦</span> {cfg.zone}</p>
   <svg viewBox="0 0 240 120" shapeRendering="crispEdges" aria-hidden="true">
    <defs><linearGradient id={gradient} x1="0%" y1="0%" x2="0%" y2="100%"><stop stopColor="#171633"/><stop offset="1" stopColor={cfg.sky}/></linearGradient></defs>
    <rect width="240" height="120" fill={`url(#${gradient})`}/>
    <path d="M0 87h240v33H0z" fill="#1e273f"/><path d="M0 105h240v1H0zm12-8h63v1H12zm153 16h67v1h-67z" fill="#605470"/>
    <path d="M11 57l30-23h154l33 23v30l-32 17H41L11 87Z" fill="#181a33"/>
    <path d="M14 83l28-18h151l31 17-28 15H42Z" fill="#55475d"/>
    <path d="M14 55l27-19h154l30 19v27l-30-15H41L14 82Z" fill={cfg.sky}/>
    <path d="M14 55l27-19v31L14 82z" fill="#41415a"/><path d="M195 36l30 19v27l-30-15z" fill="#303351"/>
    <path d="M13 54l28-20h155l30 20v4l-31-20H42L13 58z" fill="#8a7489"/>
    <path d="M11 31h4v2h-4zm22-12h1v5h-1zm-2 2h5v1h-5zm179 5h1v5h-1zm-2 2h5v1h-5z" fill={cfg.light}/>
    {design&&<g data-layer="prototype">
      <Panel x={61} y={44} width={110} height={30}/>
      <Panel x={74} y={47} width={22} height={34}/>
      <path d="M79 54h12v10H79z" fill="#916c9f"/><path d="M79 68h12v4H79z" fill={designColor}/>
      <path d="M104 50h58v17h-58z" fill="#3c3656"/>
      {[0,1,2].map(i=><path key={i} d={`M${109+i*17} 53h13v9h-13z`} fill={i<(task??0)*3?cfg.light:colors.dim}/>)}
      <Gauge x={116} y={71} width={41} value={accessibility??0} color={designColor}/>
      <path d="M112 79h78l8 5h-78z" fill="#a17791"/><path d="M112 79l8 5h78v6h-78l-8-5z" fill="#653d62"/>
      {[0,1,2,3].map(i=><path key={i} d={`M${129+i*11} 81h7v2h-7z`} fill={i<clamp(orders??0,0,4)?colors.good:colors.dim}/>)}
      <Person x={170} y={86} coat="#a269a2"/>
    </g>}
    {ops&&<g data-layer="service">
      {[0,1,2].map(i=><g key={i} transform={`translate(${53+i*27} 45)`}>
       <path d="M0 0h22v35H0z" fill="#182939"/><path d="M3 3h16v29H3z" fill="#465a75"/>
       {[0,1,2,3].map(j=><g key={j} transform={`translate(5 ${5+j*7})`}><path d="M0 0h12v5H0Z" fill="#25304a"/><path d="M2 1h2v3H2z" className={(i+j)%3===0?'specialty-signal':undefined} fill={(i+j)/7>(avail??0)?colors.poor:((errorRate??0)>.02&&j===0?colors.warn:opsColor)}/></g>)}
      </g>)}
      <Panel x={140} y={47} width={45} height={25}/>
      <Gauge x={147} y={55} width={31} value={(queue??0)/180} color={colors.warn}/>
      <Gauge x={147} y={63} width={31} value={(latency??0)/1500} color={opsColor}/>
      <path d="M127 77h69l9 5h-69z" fill="#78849a"/><path d="M127 77l9 5h69v5h-69l-9-5z" fill="#464b68"/>
      <Person x={160} y={95} coat="#4d759d"/>
    </g>}
    {product&&<g data-layer="roadmap">
      <Panel x={58} y={44} width={118} height={34}/>
      {[0,1,2].map(i=><g key={i} transform={`translate(${66+i*36} 51)`}>
       <path d="M0 0h32v21H0z" fill="#3c3a5b"/><path d="M3 3h25v2H3z" fill="#b5a2cc"/>
       {[0,1,2].map(j=><path key={j} d={`M${4+j*9} 8h7v8h-7z`} fill={i===2?(j<(retained??0)*7?colors.good:colors.dim):i===1?(j<(activation??0)*6?productColor:colors.dim):(j<(confidence??0)*3?'#e2aa98':colors.dim)}/>)}
      </g>)}
      <path d="M72 85l18-9h65l19 9-19 10H91z" fill="#8e6992"/><path d="M72 85l19 10h64l19-10v4l-19 10H91L72 89Z" fill="#514363"/>
      <path d="M106 82h21v5h-21zm27-1h12v4h-12z" fill="#e0b0cc"/>
      <Person x={91} y={92} coat="#866bb2"/><Person x={149} y={99} coat="#5e7db6"/>
    </g>}
    {founder&&<g data-layer="workshop">
      <Shelf x={65} y={43} count={clamp(Math.round(utilization*12),0,12)}/>
      <path d="M137 55h52v10h-52z" fill="#d78a78"/><path d="M141 55h7v10h-7zm13 0h7v10h-7zm13 0h7v10h-7zm13 0h7v10h-7z" fill="#f3c18c"/>
      <path d="M143 65h40v15h-40z" fill="#6f536e"/>
      <path d="M135 78h57l7 5h-57z" fill="#ba8976"/><path d="M135 78l7 5h57v7h-57l-7-5z" fill="#62485c"/>
      <Gauge x={146} y={70} width={34} value={reliability??0} color={founderColor}/>
      <path d="M155 77h12v5h-12z" fill="#3a2f47"/><path d="M157 74h8v4h-8z" fill={founderColor}/>
      <Person x={175} y={92} coat="#b57673"/>
    </g>}
    {!design&&!ops&&!product&&!founder&&<g data-layer="synthetic-monitoring">
      <Panel x={51} y={43} width={62} height={35}/>
      <path d="M62 50h40v12l-5 7-15 7-15-7-5-7z" fill="#3c6271"/><path d="M65 53h34v9l-5 6-12 5-12-5-5-6z" fill={securityColor}/>
      <path d="M75 61h5v3h2v2h2v-3h3v-3h4v3h-3v3h-2v3h-5v-2h-3v-3h-3z" fill="#20333f"/>
      <Panel x={123} y={43} width={66} height={35}/>
      <Gauge x={133} y={51} width={45} value={coverage??0} color={colors.good}/>
      <Gauge x={133} y={58} width={45} value={auth??0} color={cfg.light}/>
      {Array.from({length:8},(_,i)=><path key={i} d={`M${132+i*6} 66h4v5h-4z`} fill={i<clamp(Math.ceil((alerts??0)/3),0,8)?colors.poor:colors.dim}/>)}
      <path d="M110 80h75l7 5h-75z" fill="#6e8692"/><path d="M110 80l7 5h75v6h-75l-7-5z" fill="#435b6e"/>
      <Person x={159} y={97} coat="#599582"/>
    </g>}
    <Person x={44} y={92} coat={cfg.light}/>
    <g transform="translate(201 93)"><path d="M-6-7v-8h3v4h6v-4h3v8h-2v4h5v3h-14v-3h2v-4Z" fill="#e3935b"/><path d="M-4-7h9v3h-9z" fill="#ffe5b6"/><path d="M-3-9h2v2h-2zm5 0h2v2H2z" fill="#2c2340"/><path d="M7-5h4v2H9v2H7Z" fill="#e3935b"/></g>
    <path className="specialty-signal" d="M207 49h5v5h-5zm-175 2h4v5h-4z" fill={lamps}/>
   </svg>
   {onInteract&&actionIds.map((id,i)=><button type="button" className={'specialty-hotspot specialty-point-'+id} key={id} onClick={()=>onInteract(id)} aria-label={cfg.labels[i]} title={cfg.labels[i]}><span aria-hidden="true">{i===0?'✦':i===1?'▣':'?'}</span><span className="specialty-label" aria-hidden="true">{cfg.labels[i]}</span></button>)}
  </div>
  <figcaption className="specialty-stats">{indicators.map(({label,value,unit})=><span key={label}><small>{label}</small><strong>{print(value,unit)}</strong></span>)}</figcaption>
 </figure>;
}
