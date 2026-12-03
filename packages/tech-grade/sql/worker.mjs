import { DatabaseSync, constants as c } from 'node:sqlite';
import { expected, privateDatasets, publicDataset, schema, specs } from './fixtures.mjs';

const allowedFunctions = new Set([
  'abs','avg','coalesce','count','ifnull','iif','lower','max','min','nullif','round',
  'sum','total','upper','trim','ltrim','rtrim','length','substr','substring','replace','date','strftime',
]);
const allowedTables = new Set(Object.keys(schema));
const ROW_LIMIT = 64;
const CELL_LIMIT = 160;

function isSingleQuery(source) {
  // Tokenize quoted strings/identifiers and comments before checking the statement envelope.
  const chunks = source.match(/--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|[a-zA-Z_][a-zA-Z_0-9]*|\s+|[\s\S]/g) ?? [];
  const tokens = chunks.filter(x=>!/^\s+$/.test(x) && !x.startsWith('--') && !x.startsWith('/*'));
  if (!['SELECT','WITH'].includes(tokens[0]?.toUpperCase())) return false;
  const semicolon = tokens.indexOf(';');
  return semicolon === -1 || semicolon === tokens.length-1;
}

function freshDatabase(dataset) {
  const db = new DatabaseSync(':memory:', {allowExtension:false,enableDoubleQuotedStringLiterals:false});
  db.exec('PRAGMA hard_heap_limit = 16777216; PRAGMA temp_store = MEMORY; PRAGMA trusted_schema = OFF;');
  db.enableDefensive(true);
  for (const [table,types] of Object.entries(schema)) {
    const cols = Object.keys(types);
    db.exec('CREATE TABLE '+table+' ('+cols.map(key=>key+' '+types[key]).join(',')+') STRICT');
    const insert = db.prepare('INSERT INTO '+table+' VALUES ('+cols.map(()=>'?').join(',')+')');
    for (const row of dataset[table]) insert.run(...cols.map(key=>row[key]));
  }
  db.exec('PRAGMA query_only = ON;');
  db.setAuthorizer((action,arg1,arg2,dbName) => {
    if (action===c.SQLITE_SELECT) return c.SQLITE_OK;
    // SQLite reports column-less reads (for example COUNT(*)) without a database name.
    if (action===c.SQLITE_READ && (dbName==='main'||(dbName===null&&arg2==='')) && allowedTables.has(arg1)) return c.SQLITE_OK;
    if (action===c.SQLITE_FUNCTION && allowedFunctions.has(arg2?.toLowerCase())) return c.SQLITE_OK;
    return c.SQLITE_DENY;
  });
  return db;
}

function evaluate(dataset, chapter, source) {
  const db = freshDatabase(dataset);
  try {
    const stmt = db.prepare(source);
    if (!stmt.columns().length) throw new Error('not-row-query');
    const names = stmt.columns().map(x=>x.name);
    const spec = specs[chapter];
    if (names.length!==spec.columns.length || !spec.columns.every(name=>names.includes(name))) {
      return {code:'columns', names:spec.columns};
    }
    const items = [];
    for (const row of stmt.iterate()) {
      if (items.length >= ROW_LIMIT) return {code:'limit'};
      const cells = spec.columns.map(name=>row[name]);
      if (cells.some(cell=>typeof cell==='string' && cell.length>CELL_LIMIT ||
        cell!==null && !['number','string'].includes(typeof cell))) return {code:'limit'};
      items.push(cells);
    }
    const wanted = expected(chapter, dataset);
    const comparable = rows=> JSON.stringify(spec.ordered ? rows :
      [...rows].sort((a,b)=>String(a[0])<String(b[0])?-1:String(a[0])>String(b[0])?1:0));
    return {code:comparable(items)===comparable(wanted)?'passed':'wrong', names:spec.columns, items};
  } finally { db.close(); }
}

function grade(chapterId,source) {
  const spec = Object.hasOwn(specs,chapterId) ? specs[chapterId] : undefined;
  if (!spec || typeof source!=='string' || !isSingleQuery(source)) {
    return {passed:false,message:'Разрешён ровно один запрос SELECT или WITH … SELECT.'};
  }
  try {
    const result = evaluate(publicDataset,chapterId,source);
    if (result.code==='columns') return {passed:false,message:'Проверь столбцы и псевдонимы: '+result.names.join(', ')+'.'};
    if (result.code==='limit') return {passed:false,message:'Результат запроса слишком большой. Ограничь строки или размер значений.'};
    const preview = {columns:result.names,rows:result.items.slice(0,12)};
    if (result.code!=='passed') return {passed:false,message:'Результат не совпал с учебными данными. Проверь фильтр, группировку и порядок, заданный в условии.',preview};
    if (privateDatasets.some(data=>evaluate(data,chapterId,source).code!=='passed')) {
      return {passed:false,message:'На учебных данных получилось, но решение не проходит проверку на другом наборе. Не привязывай запрос к конкретным товарам и заказам.',preview};
    }
    return {passed:true,message:'Запрос верен на учебном и проверочных наборах данных.',preview};
  } catch {
    return {passed:false,message:'Запрос не выполнен. Проверь синтаксис, названия таблиц и разрешённые функции. Разрешено только чтение учебных таблиц.'};
  }
}

let raw='';
for await (const chunk of process.stdin) {
  raw+=chunk;
  if (raw.length>50_000) process.exit(1);
}
try {
  const {chapterId,source}=JSON.parse(raw);
  process.stdout.write(JSON.stringify(grade(chapterId,source)));
} catch { process.exitCode=1; }
