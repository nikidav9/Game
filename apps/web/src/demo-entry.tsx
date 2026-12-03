import React from 'react';
import {createRoot} from 'react-dom/client';
import OfflineCafeCampaign from './OfflineCafeCampaign';
import {BrandMark,CatPortrait} from './Scene';
import './style.css';
import './demo.css';

function Demo(){
 return <div className="demo-shell">
  <header className="demo-top"><b className="demo-identity"><BrandMark/>SkillTools</b><span className="eyebrow demo-badge">Открытое демо</span></header>
  <main>
   <section className="world-hero demo-hero">
    <div><p className="eyebrow">ПРОФЕССИЯ · МАРКЕТОЛОГ</p><h1>Осваивай профессии.<br/>Создавай свой мир.</h1>
     <p>Помоги районной кофейне «Зерно» стать прибыльной. Выбирай рекламу, проверяй гипотезы и смотри, как от твоих решений меняются поток гостей и касса.</p>
     <a className="gold-button" href="#campaign">Перейти к игре</a>
    </div>
    <aside className="demo-coach"><CatPortrait/><p><b>Тим, кот-наставник</b><br/>Сначала разберись, кто зайдёт за кофе. Охват сам по себе кассу не пополнит.</p></aside>
   </section>
   <div id="campaign" className="demo-world"><OfflineCafeCampaign/></div>
  </main>
  <footer>Учебная симуляция. Без регистрации и оплаты. Ходы сохраняются в этом браузере.</footer>
 </div>;
}
const root=document.getElementById('root');
if(root)createRoot(root).render(<React.StrictMode><Demo/></React.StrictMode>);
if(import.meta.env.PROD&&'serviceWorker' in navigator){
 window.addEventListener('load',()=>{
  const base=new URL(import.meta.env.BASE_URL,document.baseURI);
  void navigator.serviceWorker.register(new URL('sw.js',base)).catch(()=>undefined);
 },{once:true});
}
