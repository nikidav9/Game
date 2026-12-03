import {useId} from 'react';

/** Profile fields are independent; only known preset values affect the portrait. */
export type CharacterLook={appearance?:string;hair?:string;hairColor?:string;clothing?:string;avatar?:string};
type Props={look:CharacterLook;className?:string;label?:string};
const features=(look:CharacterLook)=>{
 const appearance:keyof typeof skinCol=look.appearance==='Светлая'?'Светлая':look.appearance==='Тёмная'?'Тёмная':'Смуглая';
 const hair:keyof typeof silhouettes=look.hair==='Волнистая'?'Волнистая':look.hair==='Собранная'?'Собранная':'Короткая';
 const hairColor:keyof typeof hairCol=look.hairColor==='Рыжие'?'Рыжие':look.hairColor==='Серебристые'?'Серебристые':'Каштановые';
 const clothing:keyof typeof outfit=look.clothing==='Синий'?'Синий':look.clothing==='Зелёный'?'Зелёный':'Фиолетовый';
 const avatar:'Путешественник'|'Искатель'|'Следопыт'=look.avatar==='Искатель'?'Искатель':look.avatar==='Следопыт'?'Следопыт':'Путешественник';
 return {appearance,hair,hairColor,clothing,avatar};
};
const skinCol={
 'Смуглая':['#e6aa73','#ffc58b','#a16557'],
 'Светлая':['#eec4a8','#ffe0c0','#bb8b82'],
 'Тёмная':['#9e614e','#c3825f','#663d40'],
} as const;
const hairCol={
 'Каштановые':['#573047','#ae633c','#372237'],
 'Рыжие':['#814044','#e78a48','#523044'],
 'Серебристые':['#73738c','#d4c9e8','#4b4c66'],
} as const;
const outfit={
 'Фиолетовый':['#7345b9','#56306f','#b351a6'],
 'Синий':['#4365a7','#303b73','#70a3ce'],
 'Зелёный':['#4d805f','#355747','#8db96e'],
} as const;
const silhouettes={
 'Короткая':{
  mass:'M24 8h13v2h7v5h4v7h-6v-4h-5v-3h-4v6h-8v5h-7v-6h-4v-5h3v-4h7z',
  light:'M20 12h5V8h11v2h6v4h-8v-2h-5v3h-9v4h-4v-4h4zm10 7h5v-3h5v3h-4v3h-6z',
 },
 'Волнистая':{
  mass:'M16 11h5V7h8V5h9v3h6v4h4v6h3v8h-4v7h-5v3h-5v-8h4v-6h-6v-4h-4v4h-4v-3h-4v7h-5v7h-5v-5H9v-9h3v-5h4z',
  light:'M19 11h7V8h12v3h6v5h-4v-3h-4v-2h-7v2h-9v4h-4v4h-4v-4h4v-4h3zm25 13h4v4h-3v5h-4v-5h3z',
 },
 'Собранная':{
  mass:'M9 10h4V6h8v4h4V7h12v3h7v5h4v7h-6v-3h-5v-2h-4v3h-8v4h-6v4h-6v-4h-4z',
  light:'M13 11h3V8h4v4h-3v4h-5v-3h1zm10 3h7v-3h9v2h4v3h-7v-2h-5v4h-8z',
 },
} as const;

export default function CharacterPreview({look,className='',label}:Props){
 const title=useId();
 const f=features(look);
 const [skin,skinHighlight,skinShade]=skinCol[f.appearance];
 const [hair,hairHighlight,hairShade]=hairCol[f.hairColor];
 const [coat,coatShade,coatTrim]=outfit[f.clothing];
 const hairShape=silhouettes[f.hair];
 const accessory=f.avatar;
 return <svg className={'st-character-preview '+className} viewBox="0 0 56 56" width="76" height="76" shapeRendering="crispEdges" role={label?'img':undefined} aria-labelledby={label?title:undefined} aria-hidden={label?undefined:true}>
  {label&&<title id={title}>{label+': '+f.avatar+'. '+f.appearance+' кожа, '+f.hair.toLowerCase()+' причёска, '+f.hairColor.toLowerCase()+' волосы, цвет одежды: '+f.clothing.toLowerCase()+'.'}</title>}
  <path d="M7 51V36h3v-6h7v-6h-4V12h4V8h6V4h14v3h7v4h4v17h-4v8h5v15Z" fill="#211935"/>
  <path d="M9 49V38h4v-5h10v-4h13v2h9v7h4v11Z" fill={coat}/>
  <path d="M7 51v-8h10v-6h7l-4 14zm30-17h7v4h4v11H36z" fill={coatShade}/>
  <path d="M20 15h21v6h3v9h-5v5H25v-3h-5V23h-4v-5h4Z" fill={skin}/>
  <path d="M24 19h14v2h4v5h-3v5h-5v3h-6v-4h-4v-4h-4v-4h4Z" fill={skinHighlight}/>
  <path d="M22 30h5v3h-3v-1h-2zm12 2h3v2h-3z" fill={skinShade}/>
  {f.hair==='Собранная'&&<path d="M7 17h3v-8h4V5h8v3h3v4h-4v5h-3v6h-5v-3H9v-1H7Z" fill={hairShade}/>}
  {f.hair==='Волнистая'&&<path d="M10 22h7v10h2v5h-5v-3h-3v-5H8v-6h2zm33-7h4v5h4v9h-4v5h-5v4h-6v-4h4v-5h3z" fill={hairShade}/>}
  <path d={hairShape.mass} fill={hair}/>
  <path d={hairShape.light} fill={hairHighlight}/>
  {f.hair==='Собранная'&&<path d="M14 19h3v-4h3v3h-3v5h-3z" fill="#f3bf64"/>}
  <path d="M29 24h3v3h-3zm10 0h3v3h-3zm-6 6h5v1h-5z" fill="#322136"/>
  <path d="M19 35h8v3h13v5H27v-3h-8z" fill={coatTrim}/>
  <path d="M31 40h4v4h-4z" fill="#ffcd64"/>
  {accessory==='Путешественник'&&<g>
   <path d="M11 44h3v-2h8v2h4v-2h8v2h3v9H26v2h-4v-2H11z" fill="#fdba49"/>
   <path d="M13 44h8v2h2v6h-2v-1h-8zm15 0h7v7h-8v1h-2v-6h3z" fill={coat}/>
   <path d="M22 36h2v7h-2zm-3 2h8v2h-8z" fill="#fff2b6"/>
  </g>}
  {accessory==='Искатель'&&<g>
   <path d="M12 47h3v-3h5v-4h2v-3h10v3h3v9h-3v3H22v-3h-3v3h-4v3h-4v-5h1Z" fill="#26223a"/>
   <path d="M21 39h4v-3h8v2h3v7h-2v4h-9v-2h-4v-3h-2v-3h2zM13 49h4v-3h4v3h-4v3h-4z" fill="#f4b859"/>
   <path d="M24 40h8v2h2v4h-2v2h-7v-2h-2v-4h1z" fill="#6192b6"/>
   <path d="M26 41h5v2h-5zm-2 2h3v2h-3z" fill="#b5ecf2"/>
  </g>}
  {accessory==='Следопыт'&&<g>
   <path d="M11 36h4v-3h7v3h3v11h-2v6H10V40h1Z" fill="#3c3547"/>
   <path d="M13 37h9v3h3v6h-3v4h-9v-4h-2v-6h2z" fill="#6a6948"/>
   <path d="M14 39h7v2h-7zm-1 6h7v3h-7z" fill="#b09562"/>
   <path d="M28 44h4v-2h7v2h4v7h-3v3h-9v-3h-3z" fill="#f3c466"/>
   <path d="M31 45h9v6h-9z" fill="#5b7795"/><path d="M35 44h2v3h2v2h-2v3h-2v-3h-2v-2h2z" fill="#fff0b8"/>
  </g>}
 </svg>;
}
