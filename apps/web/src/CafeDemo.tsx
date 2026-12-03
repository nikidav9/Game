import {useState} from 'react';
import {initialWorld, advanceWorld} from '../../../packages/world-engine/marketing.mjs';
import {cafeDemoChoices} from '../../../content/cafe-demo.mjs';
import Scene from './Scene';
import {type CafeDemoChoice} from './cafe-trial';

const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0});
export default function CafeDemo({onKeepTrial}:{onKeepTrial:(choice:CafeDemoChoice)=>void}){
  const [opened,setOpen]=useState(false);
  const [selected,setSelected]=useState<CafeDemoChoice>('nearby');
  const [trial,setTrial]=useState<{choice:CafeDemoChoice;result:ReturnType<typeof advanceWorld>}|null>(null);
  const start=initialWorld();
  const result=trial?.result;
  const report=result?.history[0];
  const choiceName=cafeDemoChoices.find(c=>c.id===trial?.choice)?.title;
  function simulate(){
    const choice=cafeDemoChoices.find(c=>c.id===selected);
    if(choice)setTrial({choice:selected,result:advanceWorld(start,choice.decision)});
  }
  return <section className="panel">
    <h2>Попробуй одну неделю в «Зерне»</h2>
    {!opened?<><p>Без аккаунта: выбери рекламную стратегию и посмотри, как решение повлияет на гостей и деньги.</p><button className="secondary-button" onClick={()=>setOpen(true)}>Играть без регистрации</button></>:<>
    <p>Кофейня рядом с университетом и офисами. Сейчас {start.visitors} гостей в день. Учитывай, что бюджет расходуется сразу, а выручка не равна прибыли.</p>
    <div className="scene-wrap"><Scene stage={result?.stage??start.stage} visitors={result?.visitors??start.visitors}/></div>
    <fieldset style={{minInlineSize:0}}><legend>Рекламная стратегия</legend>{cafeDemoChoices.map(c=><p key={c.id}><label><input type="radio" name="demo-strategy" value={c.id} checked={selected===c.id} onChange={()=>setSelected(c.id as CafeDemoChoice)}/> {c.title}, {rub.format(c.decision.budget)}</label></p>)}</fieldset>
    <button className="gold-button" onClick={simulate}>Рассчитать неделю</button>
    {trial&&result&&report&&<div className="feedback" aria-live="polite">
      <p>Было {start.visitors}, стало {result.visitors} гостей в день. Прибыль за неделю: {rub.format(result.profit)}.</p><p>{report.feedback}</p>
      <p><strong>Рассчитанный выбор:</strong> {choiceName}</p>
      <p>Можно продолжить без регистрации или сохранить этот выбор, чтобы начать с него первую кофейню в своём аккаунте. Сервер пересчитает результат, существующие миры не изменятся.</p>
      <button className="secondary-button" onClick={()=>onKeepTrial(trial.choice)}>Сохранить пробную неделю</button>
    </div>}
    </>}
  </section>;
}
