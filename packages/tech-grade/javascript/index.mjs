import { ExerciseError,prepare } from './runtime.mjs';
import { gradeMarkup } from './html.mjs';

const CART_CASES=[{count:0,clicks:2},{count:4,clicks:3},{count:10,clicks:1}];
const STOCK_CASES=[{id:'p1',remaining:5},{id:'p8',remaining:0},{id:'p31',remaining:18},{id:'p2',failed:true}];

export async function gradeJavaScript(chapterId,source) {
  if(typeof source!=='string'||!source.trim()) return {passed:false,message:'Напиши решение перед проверкой.'};
  try {
    let preview;
    if(chapterId==='landing'||chapterId==='checkout') preview=gradeMarkup(chapterId,source);
    else if(chapterId==='cart') {
      const run=prepare(source);
      for(const [index,test] of CART_CASES.entries()) {
        const {history}=run({kind:'cart',...test});
        if(history.some((actual,i)=>actual!==String(test.count+i+1)))
          throw new ExerciseError('После каждого нажатия #count должен показывать прежнее количество плюс один.');
        if(index===0) preview={kind:'cart',count:Number(history.at(-1)),clicks:test.clicks};
      }
    } else if(chapterId==='inventory') {
      const run=prepare(source);
      for(const [index,test] of STOCK_CASES.entries()) {
        const {answer}=run({kind:'inventory',...test});
        const expected=test.failed?'retry':test.remaining;
        if(!Object.is(answer,expected)) throw new ExerciseError(test.failed
          ? 'При сбое верни строку «retry». Нулевой остаток — не ошибка склада.'
          : 'При успехе верни числовой remaining из ответа API, в том числе 0.');
        if(index===0) preview={kind:'inventory',count:answer,error:'retry'};
      }
    } else return {passed:false,message:'Для этой главы нет лаборатории JavaScript.'};
    const messages={
      landing:'В карточке есть заголовок, видимая цена и действие. Предпросмотр адаптирует эти данные к узкому экрану.',
      checkout:'Адрес помечен обязательным, текст подписи и подсказка связаны с полем. Предпросмотр показывает нативную проверку пустого поля.',
      cart:'Счётчик сработал после каждого нажатия. Проверены разные начальные количества.',
      inventory:'Функция вернула подтверждённые остатки, не спутала 0 со сбоем и обработала отказ API.',
    };
    return {passed:true,message:messages[chapterId],preview};
  } catch(e) {
    if(e instanceof ExerciseError) return {passed:false,message:e.message};
    throw e;
  }
}
