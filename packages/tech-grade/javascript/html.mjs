import { parseFragment } from 'parse5';
import { ExerciseError } from './runtime.mjs';

const allowed = new Set(('article main section div h1 h2 h3 p span strong small b em ul ol li form label input button output fieldset legend').split(' '));
const keys = new Set(('id class name type required for aria-describedby aria-label autocomplete placeholder data-price role minlength').split(' '));
const fail = message=>{throw new ExerciseError(message);};
const attr = (node,key) => node?.attrs?.find(a=>a.name===key)?.value;
const has = (node,key) => node?.attrs?.some(a=>a.name===key)??false;
const inside = (a,b) => {for(let n=b?.parentNode;n;n=n.parentNode) if(n===a) return true;return false;};
const textOf = node => {
  const todo=[node], chunks=[];
  while(todo.length) {
    const n=todo.pop();
    if(n.nodeName==='#text') chunks.push(n.value);
    else if(n.childNodes) for(let i=n.childNodes.length-1;i>=0;i--) todo.push(n.childNodes[i]);
  }
  return chunks.join('').replace(/\s+/gu,' ').trim();
};

function learnMarkup(source) {
  if(source.length>4000) fail('Разметка должна быть не длиннее 4 000 символов.');
  const errors=[];
  const root=parseFragment(source,{onParseError:e=>errors.push(e)});
  if(errors.length) fail('Проверь HTML: обнаружена ошибка разметки.');
  const todo=[[root,0]], nodes=[],ids=new Map();
  while(todo.length) {
    const [n,d]=todo.pop();
    if(d>20||nodes.length>100) fail('Для лаборатории достаточно одной небольшой карточки или формы.');
    if(n.tagName) {
      if(!allowed.has(n.tagName)) fail('Используй только обычные элементы карточки или формы из условий.');
      for(const a of n.attrs) if(!keys.has(a.name)||a.namespace) fail('В лаборатории доступны только семантические атрибуты разметки.');
      if(has(n,'id')) {
        const id=attr(n,'id');
        if(!id||/\s/u.test(id)||ids.has(id)) fail('У каждого элемента должен быть уникальный идентификатор без пробелов.');
        ids.set(id,n);
      }
      nodes.push(n);
    }
    if(n.childNodes) for(let i=n.childNodes.length-1;i>=0;i--) todo.push([n.childNodes[i],d+1]);
  }
  return {nodes,ids};
}

export function gradeMarkup(chapterId,source) {
  const {nodes,ids}=learnMarkup(source);
  if(chapterId==='landing') {
    const card=nodes.find(n=>n.tagName==='article');
    const parts=nodes.filter(n=>inside(card,n));
    const h=parts.find(n=>n.tagName==='h2');
    const price=parts.find(n=>has(n,'data-price')||attr(n,'class')?.split(/\s+/u).includes('price'));
    const b=parts.find(n=>n.tagName==='button'&&(!has(n,'type')||attr(n,'type')==='button'));
    if(!card||!h||textOf(h).length<2) fail('Добавь название товара в заголовок h2 внутри article.');
    if(!price||!/[0-9]/u.test(textOf(price))) fail('Покажи видимую цену с цифрами в элементе с class="price" или data-price.');
    if(!b||textOf(b).length<2||inside(b,h)||inside(b,price)||inside(h,price)) fail('Добавь отдельную кнопку заказа с видимым текстом.');
    return {kind:'landing',title:textOf(h),price:textOf(price),button:textOf(b)};
  }
  const form=nodes.find(n=>n.tagName==='form');
  const fields=nodes.filter(n=>n.tagName==='input'&&inside(form,n));
  const address=fields.find(n=>attr(n,'name')==='address');
  if(!form||!address||!has(address,'required')||
    (has(address,'type')&&attr(address,'type').toLowerCase()!=='text'))
    fail('Создай форму form и добавь текстовое поле name="address" с атрибутом required.');
  if(fields.length!==1) fail('Оставь в учебной форме одно текстовое поле адреса.');
  const addressId=attr(address,'id');
  const label=nodes.find(n=>n.tagName==='label'&&inside(form,n)&&
    (has(n,'for')?addressId&&attr(n,'for')===addressId:inside(n,address)));
  if(!label||textOf(label).length<2) fail('Свяжи текстовый label с адресом через for/id или вложи поле в label.');
  const helpIds=attr(address,'aria-describedby')?.trim().split(/\s+/u)??[];
  const help=helpIds.map(id=>ids.get(id)).find(n=>n&&inside(form,n)&&['p','span','small','div','output'].includes(n.tagName)&&
    n!==label&&n.parentNode===label.parentNode&&textOf(n));
  if(!help) fail('Рядом с подписью добавь подсказку с id и свяжи ее через aria-describedby.');
  const b=nodes.find(n=>n.tagName==='button'&&inside(form,n)&&
    (!has(n,'type')||attr(n,'type').toLowerCase()==='submit')&&textOf(n).length>=2);
  if(!b) fail('Добавь кнопку отправки формы с понятной видимой подписью.');
  return {kind:'checkout',label:textOf(label),help:textOf(help),button:textOf(b)};
}
