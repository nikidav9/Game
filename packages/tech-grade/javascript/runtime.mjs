import { parse } from 'acorn';

const INPUT_LIMIT = 4000, STEPS = 1200, DEPTH = 36;
const INT_LIMIT = 1e9, TEXT_LIMIT = 512;
const RETURN = Symbol('return');
const TAG = Symbol('runtime object');
const CALL = Symbol('modeled call');
const REPLY = Symbol('modeled reply');
const FAILED = Symbol('modeled failure');
const UNINITIALIZED = Symbol('uninitialized');
const ACCEPTED = new Set((
  'Program BlockStatement VariableDeclaration VariableDeclarator Identifier Literal ExpressionStatement ' +
  'BinaryExpression LogicalExpression UnaryExpression ConditionalExpression AssignmentExpression UpdateExpression ' +
  'CallExpression MemberExpression ArrowFunctionExpression FunctionDeclaration FunctionExpression ReturnStatement IfStatement ' +
  'AwaitExpression TryStatement CatchClause EmptyStatement ObjectExpression Property ArrayExpression'
).split(' '));
const BINARY = new Set(['+', '-', '*', '/', '%', '===', '!==', '<', '>', '<=', '>=']);
const LOGICAL = new Set(['&&', '||', '??']);

export class ExerciseError extends Error {}
const err = message => { throw new ExerciseError(message); };
const invalid = () => err('Используй только конструкции из инструкции к лаборатории.');
const scalar = v => typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' || v == null;
const safe = v => {
  if ((typeof v === 'number' && (!Number.isFinite(v) || Math.abs(v) > INT_LIMIT)) ||
      (typeof v === 'string' && v.length > TEXT_LIMIT))
    err('Значение выходит за допустимые пределы.');
  return v;
};
const record = (kind, fields) => ({ [TAG]: kind, fields: new Map(Object.entries(fields)) });
const action = (name, data) => ({ [CALL]: name, data });
const env = parent => ({ parent, refs: new Map() });
function lookup(scope, name) {
  for (let frame=scope; frame; frame=frame.parent) {
    if (frame.refs.has(name)) return frame.refs.get(name);
  }
  return err('Проверь, что переменная или функция объявлена, и правильно напиши её имя.');
}
function valueOf(scope, name) {
  const x = lookup(scope, name).value;
  if (x === UNINITIALIZED) invalid();
  return x;
}
function declare(scope, name, value, mutable=false) {
  if (scope.refs.has(name) || scope.refs.size >= 64) invalid();
  scope.refs.set(name,{value,mutable});
}
const returnValue = value => ({[RETURN]: true, value});
function astFor(source) {
  if (source.length > INPUT_LIMIT) err('Код должен быть не длиннее 4 000 символов.');
  let ast;
  try { ast = parse(source,{ecmaVersion:2022,sourceType:'script'}); }
  catch { return err('Не удалось разобрать JavaScript. Проверь скобки и синтаксис.'); }
  const work = [[ast,0]];
  let nodes = 0;
  while (work.length) {
    const [n,d] = work.pop();
    if (d > DEPTH || ++nodes > 500) err('Сократи решение или разбей его на небольшие функции.');
    if (!ACCEPTED.has(n.type)) invalid();
    if (n.type === 'Literal' && !scalar(n.value)) invalid();
    if (n.type === 'Literal') safe(n.value);
    if (n.type === 'FunctionDeclaration' || n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression') {
      if (n.params.length > 8 || n.params.some(p=>p.type!=='Identifier') || n.generator) invalid();
    }
    if (n.type === 'Property' && (n.kind!=='init'||n.method||n.computed)) invalid();
    if (n.type === 'VariableDeclaration' && n.kind!=='const' && n.kind!=='let') invalid();
    if (n.optional) invalid();
    for (const v of Object.values(n)) {
      if (v && typeof v === 'object' && typeof v.type === 'string') work.push([v,d+1]);
      if (Array.isArray(v)) for (const x of v) if (x && typeof x.type === 'string') work.push([x,d+1]);
    }
  }
  return ast;
}

export function prepare(source) {
  const tree = astFor(source);
  return model => {
    let steps=0, callDepth=0;
    const step = () => { if (++steps > STEPS) err('Слишком много операций. Упрости решение.'); };
    const scope = env(null);
    const listeners = [];
    const amount=record('count',{textContent:String(model.count??0)});
    const button=record('button',{addEventListener:action('listen')});
    const document=record('document',{querySelector:action('query'),getElementById:action('getId')});
    declare(scope,'String',action('string')); declare(scope,'Number',action('number'));
    declare(scope,'parseInt',action('integer')); declare(scope,'undefined',undefined);
    if (model.kind==='cart') declare(scope,'document',document);
    const propertyName = (node,s) => {
      if (!node.computed) {
        if(node.property.type!=='Identifier') invalid();
        return node.property.name;
      }
      const k=evalExpr(node.property,s);
      if (typeof k!=='string' && !Number.isInteger(k)) invalid();
      return String(k);
    };
    function member(n,s) {
      const o=evalExpr(n.object,s), k=propertyName(n,s);
      if (!o?.[TAG] || !o.fields.has(k)) invalid();
      return [o,k];
    }
    function reference(n,s) {
      if (n.type==='Identifier') {
        const ref=lookup(s,n.name);
        return {get:()=>valueOf(s,n.name),set:v=>{if(!ref.mutable) invalid(); ref.value=v;}};
      }
      if(n.type==='MemberExpression') {
        const [o,k]=member(n,s);
        return {get:()=>o.fields.get(k),set:v=>{
          if(o!==amount || k!=='textContent'||!scalar(v)) invalid();
          o.fields.set(k,safe(String(v)));
        }};
      }
      return invalid();
    }
    const numeric=(a,b)=>{if(typeof a!=='number'||typeof b!=='number') invalid();};
    function binary(op,a,b) {
      if(!BINARY.has(op)||!scalar(a)||!scalar(b)) invalid();
      switch(op) {
        case '+':
          if(typeof a==='string'||typeof b==='string') return safe(String(a)+String(b));
          numeric(a,b); return safe(a+b);
        case '-': numeric(a,b); return safe(a-b);
        case '*': numeric(a,b); return safe(a*b);
        case '/': numeric(a,b); return safe(a/b);
        case '%': numeric(a,b); return safe(a%b);
        case '<': return a<b;
        case '>': return a>b;
        case '<=': return a<=b;
        case '>=': return a>=b;
        case '===': return a===b;
        case '!==': return a!==b;
        default: return invalid();
      }
    }
    function call(f,args) {
      step();
      if (++callDepth > 12) err('Слишком много вложенных вызовов.');
      try {
        switch(f?.[CALL]) {
          case 'user': {
            const { n, closure }=f.data, local=env(closure);
            if (n.type==='FunctionExpression'&&n.id) declare(local,n.id.name,f);
            n.params.forEach((p,i)=>declare(local,p.name,args[i],true));
            const result = n.body.type==='BlockStatement'
              ? statement(n.body,local)?.value : evalExpr(n.body,local);
            return n.async ? {[REPLY]:true,value:result} : result;
          }
          case 'query':
          case 'getId': {
            const name=f[CALL]==='getId'?'#'+args[0]:args[0];
            if (name==='#add') return button;
            if (name==='#count') return amount;
            return err('В учебной странице доступны элементы #add и #count.');
          }
          case 'listen':
            if(args.length!==2||args[0]!=='click'||args[1]?.[CALL]!=='user'||listeners.length>=8)
              return err('Передай в addEventListener событие click и функцию-обработчик.');
            listeners.push(args[1]); return undefined;
          case 'integer':
            if(!scalar(args[0]) || (args[1]!==undefined&&args[1]!==10)) invalid();
            return safe(Number.parseInt(args[0],args[1]));
          case 'string':
            if(!scalar(args[0])) invalid();
            return safe(String(args[0]));
          case 'number':
            if(!scalar(args[0])) invalid();
            return safe(Number(args[0]));
          case 'api':
            f.data.calls.push(args[0]);
            return model.failed ? {[REPLY]:true, failed:true} :
              {[REPLY]:true,value:record('data',{remaining:model.remaining})};
          default: return invalid();
        }
      } finally { --callDepth; }
    }
    function evalExpr(n,s) {
      step();
      switch(n.type) {
        case 'Literal': return n.value;
        case 'Identifier': return valueOf(s,n.name);
        case 'ArrowFunctionExpression': case 'FunctionExpression': return action('user',{n,closure:s});
        case 'MemberExpression': {const [o,k]=member(n,s); return o.fields.get(k);}
        case 'BinaryExpression': return binary(n.operator,evalExpr(n.left,s),evalExpr(n.right,s));
        case 'LogicalExpression': {
          if(!LOGICAL.has(n.operator)) invalid();
          const a=evalExpr(n.left,s);
          return n.operator==='&&'?(a&&evalExpr(n.right,s)):n.operator==='||'?(a||evalExpr(n.right,s)):(a??evalExpr(n.right,s));
        }
        case 'UnaryExpression': {
          const a=evalExpr(n.argument,s);
          if(n.operator==='!') return !a;
          if(n.operator==='typeof') return a?.[TAG]?'object':a?.[CALL]?'function':typeof a;
          if((n.operator==='+'||n.operator==='-')&&scalar(a)) return safe(n.operator==='+'?+a:-a);
          return invalid();
        }
        case 'ConditionalExpression': return evalExpr(n.test,s)?evalExpr(n.consequent,s):evalExpr(n.alternate,s);
        case 'AssignmentExpression': {
          const ref=reference(n.left,s);
          if(n.operator!=='='&&n.operator!=='+='&&n.operator!=='-=') invalid();
          const value=n.operator==='='?evalExpr(n.right,s):binary(n.operator[0],ref.get(),evalExpr(n.right,s));
          ref.set(value); return value;
        }
        case 'UpdateExpression': {
          if(n.operator!=='++'&&n.operator!=='--') invalid();
          const ref=reference(n.argument,s), a=ref.get(), b=binary(n.operator[0],a,1);
          ref.set(b); return n.prefix?b:a;
        }
        case 'CallExpression': return call(evalExpr(n.callee,s),n.arguments.map(a=>evalExpr(a,s)));
        case 'AwaitExpression': {
          const reply=evalExpr(n.argument,s);
          if(!reply?.[REPLY]) invalid();
          if(reply.failed) throw FAILED;
          return reply.value;
        }
        case 'ObjectExpression': {
          const entries=n.properties.map(p=>{
            if(p.key.type!=='Identifier'&&p.key.type!=='Literal') invalid();
            return [String(p.key.name??p.key.value),evalExpr(p.value,s)];
          });
          return record('data',Object.fromEntries(entries));
        }
        case 'ArrayExpression': {
          if(n.elements.some(x=>x===null)) invalid();
          const entries=n.elements.map((x,i)=>[String(i),evalExpr(x,s)]);
          return record('array', Object.fromEntries([...entries,['length',entries.length]]));
        }
        default: return invalid();
      }
    }
    function body(nodes,s) {
      for(const n of nodes) {
        if(n.type==='FunctionDeclaration') {
          if(!n.id) invalid(); declare(s,n.id.name,action('user',{n,closure:s}));
        } else if(n.type==='VariableDeclaration') for(const d of n.declarations) {
          if(d.id.type!=='Identifier') invalid();
          declare(s,d.id.name,UNINITIALIZED,n.kind==='let');
        }
      }
      for(const n of nodes) {
        const outcome=statement(n,s);
        if(outcome?.[RETURN]) return outcome;
      }
    }
    function statement(n,s) {
      step();
      switch(n.type) {
        case 'Program': return body(n.body,s);
        case 'BlockStatement': return body(n.body,env(s));
        case 'VariableDeclaration': {
          for(const d of n.declarations) {
            const ref=lookup(s,d.id.name);
            if(ref.value!==UNINITIALIZED) invalid();
            ref.value=d.init?evalExpr(d.init,s):undefined;
          }
          return;
        }
        case 'FunctionDeclaration': case 'EmptyStatement': return;
        case 'ExpressionStatement': evalExpr(n.expression,s); return;
        case 'ReturnStatement': return returnValue(n.argument?evalExpr(n.argument,s):undefined);
        case 'IfStatement': return evalExpr(n.test,s)?statement(n.consequent,s):n.alternate?statement(n.alternate,s):undefined;
        case 'TryStatement': {
          if(n.finalizer) invalid();
          try { return statement(n.block,s); }
          catch(ex) {
            if(ex!==FAILED||!n.handler) throw ex;
            const local=env(s);
            if(n.handler.param) {
              if(n.handler.param.type!=='Identifier') invalid();
              declare(local,n.handler.param.name,record('error',{message:'Нет ответа склада'}));
            }
            return statement(n.handler.body,local);
          }
        }
        default: return invalid();
      }
    }
    statement(tree,scope);
    if (model.kind==='cart') {
      if (!listeners.length) err('Кнопка #add должна получить обработчик click.');
      if (amount.fields.get('textContent')!==String(model.count)) err('До первого нажатия количество не должно меняться.');
      const history=[];
      for(let i=0;i<model.clicks;i++) {
        for(const f of [...listeners]) call(f,[]);
        history.push(amount.fields.get('textContent'));
      }
      return {history};
    }
    const f=valueOf(scope,'getStock');
    if(f?.[CALL]!=='user'||!f.data.n.async) err('Объяви асинхронную функцию getStock(productId, api).');
    const apiData={calls:[]};
    let answer;
    try { answer=call(f,[model.id,action('api',apiData)]).value; }
    catch(ex) { if(ex!==FAILED) throw ex; else err('Перехвати сбой учебного API с помощью try/catch.'); }
    if(apiData.calls.length!==1||apiData.calls[0]!==model.id) err('Вызови переданный api один раз и передай ему productId.');
    return {answer};
  };
}
