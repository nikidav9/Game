import {useId,useState,type CSSProperties} from 'react';
import './scene.css';
import CharacterPreview,{type CharacterLook} from './CharacterPreview';
export type SceneTarget='owner'|'cash'|'visitors'|'computer'|'mentor'|'sign'|'map';
type Profession='marketing'|'python'|'javascript'|'sql';
type SceneProps={stage?:number;visitors?:number;onInteract?:(target:SceneTarget)=>void;reducedMotion?:boolean;muted?:boolean};
const points=[
 ['owner','Владелец',65,51,'✦'],['cash','Касса и финансы',52,48,'₽'],
 ['visitors','Посетители',38,76,'♟'],['computer','Рекламный кабинет',83,64,'▣'],
 ['mentor','Кот-наставник',55,87,'?'],['sign','Вывеска',51,28,'✧'],
 ['map','Карта района',20,54,'⌖']
] as const;
const guests=[
 [94,96,'#8e60e7'],[128,103,'#389eae'],[74,105,'#cf675e'],[110,111,'#dd9b47'],
 [146,102,'#796cbb'],[94,115,'#b44372'],[66,95,'#758c56'],[166,112,'#bd785c'],
 [155,93,'#c183ad'],[134,115,'#5797bd'],[77,115,'#c59850'],[102,101,'#63a177']
] as const;
function Sprite({x,y,coat,staff=false}:{x:number;y:number;coat:string;staff?:boolean}){
 return <g transform={`translate(${x} ${y})`}>
  <path d="M-6-2H8V0H-6Z" fill="#171628" opacity=".65"/>
  <path d="M-4-10H5V-3H4V0H1V-3H0V0H-3V-3H-4Z" fill={coat}/>
  <path d="M-4-16H-2V-18H3V-16H5V-10H3V-9H-3V-11H-4Z" fill="#e8aa73"/>
  <path d="M-4-17H-2V-18H3V-17H5V-14H2V-15H-1V-13H-4Z" fill={staff?'#b37842':'#483147'}/>
  <path d="M-1-13h1v1h-1zm4 0h1v1H3z" fill="#322136"/>
  {staff&&<path d="M-2-8H3V-3H-2Z" fill="#ebcfb0"/>}
 </g>;
}
function Table({x,y,tier}:{x:number;y:number;tier:number}){
 return <g transform={`translate(${x} ${y})`}>
  <path d="M-9-6h2v7h-2zm17 0h2v7H8zm-8 3h2v7H0z" fill="#382536"/>
  <path d="M-10-10L2-15L12-10L-1-4Z" fill={tier>2?'#e7ab62':'#bc7952'}/>
  <path d="M-10-10L-1-4L12-10V-7L-1-1L-10-7Z" fill="#7b4a43"/>
  <path d="M0-12h4v3H0zm3 1h2v1H3z" fill="#fff0c4"/>
 </g>;
}
const asset=(file:string)=>`${import.meta.env.BASE_URL}art/${file}.svg`;
export function BrandMark({className=''}:{className?:string}){
 return <img className={'st-brand-mark '+className} src={asset('mark')} width="48" height="48" alt=""/>;
}
export function CatPortrait({className=''}:{className?:string}){
 return <img className={'st-cat-portrait '+className} src={asset('cat')} width="64" height="64" alt=""/>;
}
export function HeroPortrait({className='',variant=0,look,label}:{className?:string;variant?:number;look?:CharacterLook;label?:string}){
 const mode=variant===1?'Искатель':variant===2?'Следопыт':'Путешественник';
 if(look||variant)return <CharacterPreview look={{avatar:mode,...look}} label={label} className={'st-hero-portrait '+className}/>;
 return <img className={'st-hero-portrait '+className} src={asset('hero')} width="76" height="76" alt={label??''}/>;
}
export default function Scene({stage=1,visitors=12,onInteract,reducedMotion=false}:SceneProps){
 const pattern=useId(),lights=useId();
 const [zoom,setZoom]=useState(false);
 const tier=Math.min(5,Math.max(1,Math.floor(stage||1)));
 const crowd=Math.min(guests.length,Math.max(0,Math.round((visitors||0)/6)));
 return <figure className={'st-scene'+(reducedMotion?' st-still':'')} aria-label="Игровая сцена кофейни «Зерно»">
  <div className={'st-scene-view'+(zoom?' st-zoom':'')}>
   <div className="st-scene-field">
    <svg viewBox="0 0 220 140" aria-hidden="true" shapeRendering="crispEdges">
     <defs>
      <linearGradient id={lights} x1="0%" y1="0%" x2="0%" y2="100%"><stop stopColor="#111839"/><stop offset="1" stopColor="#3a2b59"/></linearGradient>
      <pattern id={pattern} width="12" height="8" patternUnits="userSpaceOnUse"><rect width="12" height="8" fill="#845649"/><path d="M0 0h12v1H0zm6 4h6v1H6zM0 7h12v1H0z" fill="#744936"/><path d="M2 2h3v1H2zm7 4h2v1H9z" fill="#a97251"/></pattern>
     </defs>
     <rect width="220" height="140" fill={`url(#${lights})`}/>
     <path d="M0 91L220 84V140H0Z" fill="#2c3352"/><path d="M0 103H220V140H0Z" fill="#454361"/>
     <path d="M0 108h48v1H0zm179 15h41v1h-41zm-155 19v-8h32v1H25zm147-33v-2h49v1h-48zM0 129h24v1H0zm190 7h30v1h-30z" fill="#695671"/>
     <path className="st-cloud" d="M2 39h18v2H2zm3-3h10v3H5zm130-19h18v2h-18zm3-2h11v2h-11zm29 11h20v2h-20zm3-2h14v2h-14z" fill="#605487"/>
     <path d="M14 30h1v5h-1zm-2 2h5v1h-5zm184-1h1v5h-1zm-2 2h5v1h-5zm-79-20h1v2h-1zm-51 9h1v2h-1zm126-9h1v2h-1zm-162 7h1v2h-1z" fill="#d0abd9"/>
     {tier>=4&&<g><path d="M157 57L177 45H211V103H157Z" fill="#594061"/><path d="M156 57L176 43H211L220 57Z" fill="#9d5b6b"/><path d="M166 64H204V68H166Z" fill="#e6ab5a"/><path d="M176 76H197V98H176Z" fill="#c28963"/><path d="M178 78H185V94H178ZM187 78H194V94H187Z" fill="#ffc988"/></g>}
     {tier>=5&&<path d="M196 43h2V24h10v3h-10zm3-9h11v3h-11z" fill="#ffc763"/>}
     <path d="M22 104L64 78H159L207 101L160 128H63Z" fill="#201a33"/>
     <path d="M24 96L66 74H155L200 96L155 120H69Z" fill={`url(#${pattern})`}/>
     <path d="M24 96L69 120H155L200 96V102L155 127H69L24 102Z" fill="#53303f"/>
     <path d="M24 96L69 120H155L200 96" fill="none" stroke="#be8253" strokeWidth="2"/>
     <path d="M24 57L68 36H155L200 57V94L155 74H68L24 94Z" fill="#6d4543"/>
     <path d="M24 57L67 37V75L24 95Z" fill="#87514b"/><path d="M155 37L198 57V93L155 75Z" fill="#563444"/>
     <path d="M66 33H158V40H66z M26 55L67 35L67 40L26 61Z M157 35L198 55V61L157 40Z" fill="#c17f65"/>
     <path d="M32 63L49 55V69L32 77Z M162 52L183 62V76L162 66Z" fill="#171930"/>
     <path d="M34 64L47 58V67L34 73Z M164 55L181 63V73L164 65Z" fill={tier>1?'#ffc981':'#9b737a'}/>
     <path d="M173 58v10h1V58z M39 61v9h1v-9z" fill="#795048"/>
     <path d="M74 44H153V65H74Z" fill="#4a3041"/><path d="M77 46H150V62H77Z" fill={tier>1?'#bd7646':'#865944'}/>
     <path d="M81 49H146V59H81Z" fill="#3d263b"/><path d="M95 50H100V56H95zM104 50H109V56H104zM113 50H118V56H113zM122 50H127V56H122z" fill={tier>2?'#ffd282':'#e7a36a'}/>
     {tier>1&&<path d="M77 44h3v3h-3zm70 0h3v3h-3zm-70 17h3v3h-3zm70 0h3v3h-3z" fill="#ffda91"/>}
     <path d="M85 76L109 64L159 64L136 76Z" fill="#d39363"/><path d="M85 76H136L159 64V76L136 89H85Z" fill="#513144"/><path d="M88 79h42v6H88z" fill="#9b5b4b"/>
     <path d="M108 68h11v5h-11z" fill="#301f38"/><path d="M110 65h7v4h-7z" fill="#68d5cf"/><path d="M133 66h11v4h-11zm2-6h7v6h-7z" fill={tier>1?'#daa470':'#544b62'}/>
     <path d="M173 81L192 90V100L173 91Z" fill="#4f2d3f"/><path d="M170 80L177 76L198 86L191 91Z" fill="#bb7656"/><path d="M181 76L190 80V85L181 81Z" fill="#161c33"/><path d="M182 77L189 80V83L182 80Z" fill="#8bbadc"/>
     <path d="M43 83h11v9H43z" fill="#442c44"/><path d="M44 76h9v8h-9z" fill="#231e36"/><path d="M45 77h7v6h-7z" fill="#dfb883"/><path d="M46 81h5v1h-5zm3-3h1v5h-1z" fill="#a16559"/>
     <path d="M28 103h7v8h-7zm160 8h7v8h-7z" fill="#7a4846"/><path d="M25 97h12v7H25zM185 104h12v8h-12z" fill="#37664d"/><path d="M28 96h5v4h-5zm161 7h5v5h-5z" fill="#78af5e"/>
     {[[69,102],[98,113],[127,105],...(tier>1?[[149,111]]:[]),...(tier>2?[[169,103]]:[])].map(([x,y])=><Table key={x} x={x} y={y} tier={tier}/>)}
     <Sprite x={145} y={82} coat="#995440" staff/>
     {tier>=3&&<Sprite x={157} y={87} coat="#6d986f" staff/>}
     {guests.slice(0,crowd).map(([x,y,coat],i)=><g key={x+':'+y} className={i%4===0?'st-patron':''}><Sprite x={x} y={y} coat={coat}/></g>)}
     <g transform="translate(116 120)"><path d="M-4-7V-12H-2V-10H3V-12H5V-5H3V-2H6V0H-5V-2H-3V-5Z" fill="#e28c50"/><path d="M-2-7H4V-4H-3V-6Z" fill="#ffe2ad"/><path d="M-3-7h1v1h-1zm4 0h1v1H1z" fill="#352437"/></g>
     <path d="M71 40h1v7h-1zm84 0h1v7h-1z" fill="#d9a069"/><path d="M69 46h5v3h-5zm84 0h5v3h-5z" className="st-lamp" fill="#ffcc78"/>
    </svg>
    {onInteract&&points.map(([id,label,x,y,icon])=><button type="button" className={'st-hotspot st-hotspot-'+id} key={id} style={{left:x+'%',top:y+'%'}} onClick={()=>onInteract(id)} aria-label={label} title={label}>{icon}<span className="st-hotspot-label" aria-hidden="true">{label}</span></button>)}
   </div>
  </div>
  <figcaption className="st-scene-caption"><span><span aria-hidden="true">✦ </span>Кофейня «Зерно» · Этап {tier} из 5</span><button type="button" aria-label="Увеличить игровую сцену" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?'×1':'×1,3'}</button></figcaption>
 </figure>;
}
export {Scene};
const professions=[['marketing','Маркетинг','▥'],['python','Python','Py'],['javascript','JavaScript','JS'],['sql','SQL','▤']] as const;
export function WorldMap({onChoose}:{onChoose?:(profession:Profession)=>void}){
 return <div className="st-world-map" aria-label="Карта профессий">
  <img className="st-map-landscape" src={asset('islands')} alt=""/>
  <div className="st-map-path">{professions.map(([id,label,glyph],i)=>{
    const style={'--node':i} as CSSProperties;
    const c=<><span className="st-map-glyph" aria-hidden="true">{glyph}</span><span>{label}</span></>;
    return onChoose?<button key={id} type="button" className={'st-map-node node-'+id} onClick={()=>onChoose(id)} style={style}>{c}</button>:<div key={id} className={'st-map-node node-'+id} style={style}>{c}</div>;
  })}</div>
  <HeroPortrait className="st-map-hero"/>
 </div>;
}
