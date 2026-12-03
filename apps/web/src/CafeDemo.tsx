import {useState} from 'react';
import {initialWorld, advanceWorld} from '../../../packages/world-engine/marketing.mjs';
import Scene from './Scene';

const choices=[
  {id:'nearby',title:'Предложить комбо студентам рядом с кофейней',decision:{audience:'students',channel:'local',offer:'combo',budget:3200,retention:'none',strategy:'balanced'}},
  {id:'wide',title:'Показать рекламу авторского кофе офисным сотрудникам',decision:{audience:'office',channel:'social',offer:'quality',budget:9000,retention:'none',strategy:'growth'}},
];
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0});
export default function CafeDemo(){
  const [opened,setOpen]=useState(false);
  const [selected,setSelected]=useState(choices[0].id);
  const [result,setResult]=useState<ReturnType<typeof advanceWorld>|null>(null);
  const start=initialWorld();
  const report=result?.history[0];
  return <section className="panel">
    <h2>Попробуй одну неделю в «Зерне»</h2>
    {!opened?<><p>Без аккаунта: выбери рекламную стратегию и посмотри, как решение повлияет на гостей и деньги.</p><button className="secondary-button" onClick={()=>setOpen(true)}>Играть без регистрации</button></>:<>
    <p>Кофейня рядом с университетом и офисами. Сейчас {start.visitors} гостей в день. Учитывай, что бюджет расходуется сразу, а выручка не равна прибыли.</p>
    <div className="scene-wrap"><Scene stage={result?.stage??start.stage} visitors={result?.visitors??start.visitors}/></div>
    <fieldset><legend>Рекламная стратегия</legend>{choices.map(c=><p key={c.id}><label><input type="radio" name="demo-strategy" value={c.id} checked={selected===c.id} onChange={()=>setSelected(c.id)}/> {c.title}, {rub.format(c.decision.budget)}</label></p>)}</fieldset>
    <button className="gold-button" onClick={()=>setResult(advanceWorld(start,choices.find(c=>c.id===selected)!.decision))}>Рассчитать неделю</button>
    {result&&report&&<div className="feedback" aria-live="polite"><p>Было {start.visitors}, стало {result.visitors} гостей в день. Прибыль за неделю: {rub.format(result.profit)}.</p><p>{report.feedback}</p><p>Выбери другую стратегию, чтобы сравнить. Демо не влияет на аккаунт.</p></div>}
    </>}
  </section>
}
