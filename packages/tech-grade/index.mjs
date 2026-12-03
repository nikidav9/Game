import {execFile} from 'node:child_process';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {gradeSql} from './sql/index.mjs';

const pythonScript=fileURLToPath(new URL('./python/grade.py',import.meta.url));
const javascriptScript=fileURLToPath(new URL('./javascript/worker.mjs',import.meta.url));
const javascriptDir=fileURLToPath(new URL('./javascript/',import.meta.url));
const libraries=fileURLToPath(new URL('../../node_modules/',import.meta.url));
const pythonEnv={PATH:process.env.PATH??'/usr/bin:/bin',LANG:'C.UTF-8',PYTHONIOENCODING:'utf-8'};
const MAX_SOURCE_BYTES=4000;
const supported=new Set(['python','javascript','sql']);
export class GraderUnavailable extends Error {
  constructor(){super('Проверка временно недоступна. Ход не сохранён.');this.name='GraderUnavailable'}
}
const invalid=(message)=>({passed:false,message});
let active=0;
const activeLimit=8;

function isolatedCheck(trackId,chapterId,source) {
  const python=trackId==='python';
  const file=python?'python3':process.execPath;
  const args=python?['-I','-S',pythonScript]:[
    '--permission','--max-old-space-size=48',
    '--allow-fs-read='+javascriptDir,'--allow-fs-read='+libraries,javascriptScript
  ];
  return new Promise((resolve,reject)=>{
    const child=execFile(file,args,{timeout:2500,killSignal:'SIGKILL',maxBuffer:32768,
      encoding:'utf-8',env:python?pythonEnv:{},cwd:tmpdir()},(error,stdout)=>{
      if(error)return error.killed?
        resolve(invalid('Проверка превысила лимит времени. Упрости решение.')):reject(new GraderUnavailable());
      try{resolve(JSON.parse(stdout))}catch{reject(new GraderUnavailable())}
    });
    child.stdin.on('error',()=>{ /* Exit/failure is reported by execFile. */ });
    child.stdin.end(JSON.stringify({chapterId,source}));
  });
}
export async function gradeTech(trackId,chapterId,source) {
  if(!supported.has(trackId)||typeof chapterId!=='string'||!/^[a-z]{1,20}$/.test(chapterId))return invalid('Задание недоступно.');
  if(typeof source!=='string'||!source.trim())return invalid('Введи решение в редактор.');
  if(Buffer.byteLength(source,'utf8')>MAX_SOURCE_BYTES)return invalid('Сократи решение до 4000 байт.');
  if(active>=activeLimit)throw new GraderUnavailable();
  active++;
  try {
    const result=await (trackId==='sql'?gradeSql(chapterId,source):isolatedCheck(trackId,chapterId,source));
    if(!result||typeof result.passed!=='boolean'||typeof result.message!=='string'||Buffer.byteLength(JSON.stringify(result),'utf8')>20000)throw new GraderUnavailable();
    return result;
  }finally{active--}
}
