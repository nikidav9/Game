const labels:Record<string,string>={marketing:'Маркетинг',python:'Python',javascript:'JavaScript',sql:'Аналитика SQL',agency:'Рекламное агентство','online-school':'Онлайн-школа',store:'Интернет-магазин','mobile-app':'Мобильное приложение',b2b:'B2B',uxui:'UX/UI-дизайн',devops:'DevOps','product-manager':'Product Manager',founder:'Предпринимательство',security:'Защита систем'};
const record=(o:unknown):Record<string,unknown>=>o!==null&&typeof o==='object'&&!Array.isArray(o)?o as Record<string,unknown>:{};
const line=(o:unknown)=>typeof o==='string'?o.replace(/[\x00-\x1f\x7f]+/g,' ').slice(0,550):'';
export function createPortfolio(worlds:unknown[]) {
  return {
    document:'SkillTools · Учебное портфолио',
    disclaimer:'Результаты получены в симуляциях. Это не сведения о трудоустройстве или официальная квалификация.',
    projects:worlds.map(w=>{
      const state=record(record(w).state);
      const track=typeof state.trackId==='string'&&Object.hasOwn(labels,state.trackId)?state.trackId:'marketing';
      const history=Array.isArray(state.history)?state.history:[];
      return {
        direction:labels[track],
        completed:state.status==='complete'||state.status==='won'||state.status==='completed',
        rounds:history.slice(0,30).reverse().map(r=>{
          const report=record(r);
          const metrics=Object.fromEntries(Object.entries(record(report.metrics)).filter(([,v])=>typeof v==='number'&&Number.isFinite(v)));
          return {period:report.week??report.period,chapter:report.chapter,outcome:line(report.feedback),metrics};
        }),
      };
    }).filter(p=>p.rounds.length>0),
  };
}
export default function PortfolioExport({worlds}:{worlds:unknown[]}) {
  const portfolio=createPortfolio(worlds);
  function download() {
    const data=new Blob([JSON.stringify(portfolio,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(data);
    const link=document.createElement('a'); link.href=url;link.download='SkillTools-portfolio.json';link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <section className="panel"><h2>Учебное портфолио</h2>
    <p>Скачай результаты подтверждённых ходов, чтобы разобрать решения. Личные данные, код и учётная информация в файл не попадают.</p>
    {portfolio.projects.length>0?<><p>Миров с подтверждёнными результатами: {portfolio.projects.length}.</p><button className="secondary-button" onClick={download}>Скачать портфолио JSON</button></>:<p>Заверши первый игровой ход, чтобы заполнить портфолио.</p>}
  </section>;
}
