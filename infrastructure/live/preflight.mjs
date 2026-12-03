/** Offline deployment.env validator. Does not source the file, launch Docker, or contact any service. */
import { constants as fsConstants } from 'node:fs';
import { open,realpath } from 'node:fs/promises';
import { createPrivateKey,X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { isAbsolute,join,relative,sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_ENV=64*1024;
const MAX_PEM=1024*1024;
const known=new Set([
  'LIVE_DOMAIN','TLS_DIR','LIVE_EDGE_SUBNET','LIVE_EDGE_DYNAMIC_RANGE','LIVE_EDGE_WEB_IP',
  'POSTGRES_ADMIN_PASSWORD','POSTGRES_APP_PASSWORD','SMTP_URL','MAIL_FROM','REQUIRE_VERIFIED_EMAIL',
  'GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GITHUB_OAUTH_CLIENT_ID','GITHUB_OAUTH_CLIENT_SECRET',
]);
const DNS=/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED=/^(?:.*\.)?(?:localhost|test|invalid|example|example\.(?:com|net|org))$/;
const MAIL=/^[^\s@\x00-\x1f<>]+@[^\s@\x00-\x1f<>]+\.[^\s@\x00-\x1f<>]+$/u;
const AUTH_SETTING=/^[\x21-\x7e]{1,512}$/;
const URL_SAFE=/^[A-Za-z0-9_-]{32,512}$/;
const textDecoder=new TextDecoder('utf-8',{fatal:true});
const error=(key,message,line)=>({key,message,...(line===undefined?{}:{line})});
const cleanValue=(value)=>!/\p{Cc}/u.test(value);

function parseOne(raw) {
  const value=raw.replace(/^[\t ]+/,'');
  if(value.startsWith("'")||value.startsWith('"')){
    const quote=value[0];
    const end=value.indexOf(quote,1);
    if(end<0||!/^\s*(?:#.*)?$/.test(value.slice(end+1))) return undefined;
    const inner=value.slice(1,end);
    // Keep semantics exact (literal subset of Compose's dotenv syntax).
    if(!cleanValue(inner)||inner.includes('\\')||quote==='"'&&inner.includes('$'))return undefined;
    return inner;
  }
  if(value.startsWith('#')&&value.length===raw.length)return undefined;
  const decommented=value.startsWith('#')?'':value.replace(/[\t ]+#.*$/,'').replace(/[\t ]+$/,'');
  if(!cleanValue(decommented)||/[\s"'\\$]/u.test(decommented))return undefined;
  return decommented;
}

export function parseDeploymentEnv(text) {
  const values=Object.create(null);
  const errors=[];
  if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX_ENV) {
    return {values,errors:[error('ENV_FILE','Файл переменных должен быть текстом не больше 64 КБ.')]};
  }
  for(const [index,line] of text.replace(/^\ufeff/,'').split(/\r?\n/).entries()){
    const n=index+1;
    if(/^\s*(?:#.*)?$/.test(line))continue;
    const match=line.match(/^[\t ]*([A-Z][A-Z_0-9]*)[\t ]*=(.*)$/);
    if(!match){errors.push(error('ENV_FILE','Ожидается однострочная запись KEY=value.',n));continue;}
    const name=match[1];
    if(!known.has(name)){errors.push(error('ENV_FILE','Неизвестная переменная live-конфигурации.',n));continue;}
    if(Object.hasOwn(values,name)){errors.push(error(name,'Переменная указана повторно.',n));continue;}
    const value=parseOne(match[2]);
    if(value===undefined){
      errors.push(error(name,'Нужен литерал без подстановок, экранирования и переносов строки. Значения с пробелами или $ заключите в одинарные кавычки.',n));
      continue;
    }
    values[name]=value;
  }
  return {values,errors:errors.slice(0,40)};
}

function numberIP(addr){
  if(isIP(addr)!==4)return undefined;
  return addr.split('.').reduce((n,x)=>n*256+Number(x),0);
}
function range(cidr){
  const match=typeof cidr==='string'&&cidr.match(/^([^/]+)\/(\d{1,2})$/);
  if(!match)return undefined;
  const first=numberIP(match[1]),bits=Number(match[2]);
  if(first===undefined||String(bits)!==match[2]||bits<0||bits>32)return undefined;
  const size=2**(32-bits);
  if(first%size!==0)return undefined;
  return {first,last:first+size-1};
}
const rfc1918=['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'].map(range);
function smtpURL(value){
  if(!value||!cleanValue(value)||/\s/.test(value))return false;
  try {
    const url=new URL(value);
    if(!['smtp:','smtps:'].includes(url.protocol)||!url.hostname
       ||!['','/'].includes(url.pathname)||url.search||url.hash||url.port==='0')return false;
    return cleanValue(decodeURIComponent(url.username))&&cleanValue(decodeURIComponent(url.password));
  } catch{return false;}
}

export function validateDeploymentEnv(values,{environment={}}={}) {
  const errors=[];
  const need=(name,msg)=>errors.push(error(name,msg));
  const domain=values.LIVE_DOMAIN??'';
  if(!DNS.test(domain)||domain.length>253||RESERVED.test(domain)){
    need('LIVE_DOMAIN','Укажите публичное DNS-имя в нижнем регистре, без схемы, порта, пути или тестового суффикса.');
  }
  const tls=values.TLS_DIR??'';
  if(!isAbsolute(tls)||!cleanValue(tls))need('TLS_DIR','Укажите абсолютный путь к локальному каталогу сертификатов.');
  const admin=values.POSTGRES_ADMIN_PASSWORD??'', app=values.POSTGRES_APP_PASSWORD??'';
  for(const [key,password] of [['POSTGRES_ADMIN_PASSWORD',admin],['POSTGRES_APP_PASSWORD',app]]){
    if(!URL_SAFE.test(password))need(key,'Нужен отдельный URL-безопасный пароль длиной от 32 символов.');
  }
  if(admin&&app&&admin===app)need('POSTGRES_APP_PASSWORD','Пароли администратора и приложения должны отличаться.');

  const network=range(values.LIVE_EDGE_SUBNET||'172.31.219.0/28');
  const pool=range(values.LIVE_EDGE_DYNAMIC_RANGE||'172.31.219.8/29');
  const web=numberIP(values.LIVE_EDGE_WEB_IP||'172.31.219.2');
  if(!network||!rfc1918.some(p=>network.first>=p.first&&network.last<=p.last)||network.last-network.first<7){
    need('LIVE_EDGE_SUBNET','Требуется частная IPv4-подсеть в канонической записи CIDR, не меньше /29.');
  }
  if(!network||!pool||pool.first<=network.first||pool.last>network.last||
     Math.min(pool.last,network.last-1)-Math.max(pool.first,network.first+2)<1){
    need('LIVE_EDGE_DYNAMIC_RANGE','Укажите динамический CIDR-пул внутри edge-подсети с местом под минимум два контейнера.');
  }
  if(web===undefined||!network||web<=network.first+1||web>=network.last||pool&&web>=pool.first&&web<=pool.last){
    need('LIVE_EDGE_WEB_IP','Фиксированный IP Nginx должен быть внутри edge-подсети, вне шлюза, broadcast и динамического пула.');
  }

  const requireVerified=values.REQUIRE_VERIFIED_EMAIL||'0';
  if(!['0','1'].includes(requireVerified))need('REQUIRE_VERIFIED_EMAIL','Допустимы только 0 и 1.');
  const smtp=values.SMTP_URL??'',from=values.MAIL_FROM??'';
  if(smtp||from||requireVerified==='1'){
    if(!smtpURL(smtp))need('SMTP_URL','Укажите корректный smtp:// или smtps:// URL без query, фрагмента или пути.');
    if(from.length>254||!MAIL.test(from))need('MAIL_FROM','Укажите один адрес отправителя без имени или дополнительных заголовков.');
  }
  const modes={mail:Boolean(smtp&&from),verifiedEmail:requireVerified==='1',google:false,github:false};
  for(const name of ['GOOGLE','GITHUB']){
    const pairing=[name+'_OAUTH_CLIENT_ID',name+'_OAUTH_CLIENT_SECRET'];
    if(pairing.every(key=>!values[key]))continue;
    for(const key of pairing)if(!AUTH_SETTING.test(values[key]??''))need(key,'Для OAuth должны быть заданы обе настройки; пробелы не допускаются.');
    modes[name.toLowerCase()]=pairing.every(key=>AUTH_SETTING.test(values[key]??''));
  }
  // Compose's shell environment wins over --env-file. Fail rather than report
  // a green file check while a different value would actually be used at launch.
  for(const key of known){
    if(Object.hasOwn(environment,key)&&environment[key]!==values[key]){
      need(key,'Экспортированное значение переопределяет deployment.env. Уберите его из окружения и повторите проверку.');
    }
  }
  return {errors,modes};
}

async function boundedRegularFile(path,max,{nofollow=false,env=false,privateKey=false}={}){
  const flags=fsConstants.O_RDONLY|fsConstants.O_NONBLOCK|(nofollow?fsConstants.O_NOFOLLOW:0);
  const file=await open(path,flags);
  try {
    const stat=await file.stat();
    if(!stat.isFile()||stat.size>max)throw new Error('inaccessible or oversized');
    if(env&&(stat.mode&0o7777)!==0o600)throw new Error('bad env mode');
    if(privateKey&&(stat.mode&0o037)!==0)throw new Error('bad certificate key mode');
    const buffer=Buffer.alloc(max+1);
    let offset=0;
    while(offset<buffer.length){
      const {bytesRead}=await file.read(buffer,offset,buffer.length-offset,null);
      if(!bytesRead)break;
      offset+=bytesRead;
    }
    if(offset>max)throw new Error('oversized');
    return buffer.subarray(0,offset);
  } finally {await file.close();}
}

function insideDirectory(root,target){
  const sub=relative(root,target);
  return Boolean(sub)&&sub!=='..'&&!sub.startsWith('..'+sep)&&!isAbsolute(sub);
}

export async function inspectCertificates(tlsDir,domain,{now=Date.now()}={}){
  if(!isAbsolute(tlsDir))return {errors:[error('TLS_DIR','Нужен абсолютный каталог сертификатов.')],warnings:[]};
  const errors=[],warnings=[];
  let cert,key;
  try{
    const root=await realpath(tlsDir);
    const chain=await realpath(join(root,'fullchain.pem'));
    if(!insideDirectory(root,chain))throw new Error('outside mounted TLS directory');
    const pem=await boundedRegularFile(chain,MAX_PEM,{nofollow:true});
    const text=textDecoder.decode(pem);
    const certs=text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)??[];
    if(!certs.length||text.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,'').trim()){
      throw new Error('bad certificate syntax');
    }
    const chainCertificates=certs.map(inner=>new X509Certificate(inner));
    cert=chainCertificates[0];
  } catch {
    errors.push(error('TLS_DIR','Не удалось прочитать корректный fullchain.pem внутри каталога сертификатов.'));
  }
  try{
    const root=await realpath(tlsDir);
    const privkey=await realpath(join(root,'privkey.pem'));
    if(!insideDirectory(root,privkey))throw new Error('outside mounted TLS directory');
    key=createPrivateKey(await boundedRegularFile(privkey,MAX_PEM,{privateKey:true,nofollow:true}));
  } catch{
    errors.push(error('TLS_DIR','Не удалось прочитать privkey.pem внутри каталога сертификатов. Проверьте формат и закрытые права файла.'));
  }
  if(cert){
    if(!cert.checkHost(domain,{subject:'never'}))errors.push(error('LIVE_DOMAIN','Сертификат не покрывает указанное DNS-имя в SAN.'));
    const from=Date.parse(cert.validFrom),to=Date.parse(cert.validTo);
    if(!Number.isFinite(from)||!Number.isFinite(to)||now<from||now>=to){
      errors.push(error('TLS_DIR','Сертификат ещё не действителен или уже просрочен.'));
    } else if(to-now<14*86_400_000){
      warnings.push(error('TLS_DIR','Срок действия сертификата истекает менее чем через 14 дней.'));
    }
    if(key&&!cert.checkPrivateKey(key))errors.push(error('TLS_DIR','Закрытый ключ не соответствует сертификату.'));
  }
  return {errors,warnings};
}

export async function preflight(path,{environment={},checkTls=false}={}){
  if(!isAbsolute(path??''))return {errors:[error('ENV_FILE','Укажите абсолютный путь к deployment.env.')],warnings:[]};
  let text;
  try {text=textDecoder.decode(await boundedRegularFile(path,MAX_ENV,{env:true,nofollow:true}));}
  catch {return {errors:[error('ENV_FILE','Нужен доступный обычный UTF-8 файл с режимом 0600, не ссылка и не больше 64 КБ.')],warnings:[]};}
  const parsed=parseDeploymentEnv(text);
  if(parsed.errors.length)return {errors:parsed.errors,warnings:[]};
  const config=validateDeploymentEnv(parsed.values,{environment});
  if(config.errors.length||!checkTls)return {...config,warnings:[]};
  const tls=await inspectCertificates(parsed.values.TLS_DIR,parsed.values.LIVE_DOMAIN);
  return {...config,...tls};
}

async function cli(args){
  const checkTls=args.includes('--check-tls');
  const paths=args.filter(arg=>arg!=='--check-tls');
  if(paths.length>1||paths.some(arg=>arg.startsWith('-'))||args.length>2){
    console.error('Использование: node infrastructure/live/preflight.mjs [--check-tls] /absolute/deployment.env');
    return 2;
  }
  const result=await preflight(paths[0]??process.env.SKILLTOOLS_LIVE_ENV,{environment:process.env,checkTls});
  for(const {key,line,message} of result.errors){
    console.error(`Ошибка: ${key}${line===undefined?'':' (строка '+line+')'}: ${message}`);
  }
  for(const {key,message} of result.warnings)console.error(`Внимание: ${key}: ${message}`);
  if(result.errors.length)return 1;
  console.log('Локальная конфигурация проверена. Секреты не выводились. Сетевые сервисы не проверялись.');
  console.log('Почта: '+(result.modes.mail?'настроена':'отключена')+
    '; Google OAuth: '+(result.modes.google?'настроен':'отключён')+
    '; GitHub OAuth: '+(result.modes.github?'настроен':'отключён')+'.');
  if(checkTls)console.log('Локально проверены имя, срок и ключ сертификата. Доверие цепочки УЦ не проверялось.');
  return 0;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{process.exitCode=await cli(process.argv.slice(2));}
  catch{console.error('Не удалось завершить локальную проверку конфигурации.');process.exitCode=1;}
}
