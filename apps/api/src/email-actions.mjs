import { createToken } from './password.mjs';

export const mailLifetimes = Object.freeze({verify:86400,reset:1800,'change-email':1800});
export function actionLink(origin,purpose,token) {
  const url = new URL(origin);
  if (!['http:','https:'].includes(url.protocol) || url.origin !== origin)
    throw new Error('Email links require an exact HTTP(S) APP_ORIGIN without a path');
  if (!Object.hasOwn(mailLifetimes,purpose) || !/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new Error('Invalid email action');
  url.hash = new URLSearchParams({auth:purpose,token}).toString();
  return url.href;
}

function mailContent(origin,email,purpose,token) {
  const reset = purpose === 'reset';
  const change = purpose === 'change-email';
  const subject = change ? 'SkillTools: смена адреса почты' : reset ? 'SkillTools: восстановление доступа' : 'SkillTools: подтверждение почты';
  const intent = change ? 'подтвердить новый адрес почты' : reset ? 'установить новый пароль' : 'подтвердить адрес почты';
  const lifetime = change || reset ? '30 минут' : '24 часа';
  return {to:email,subject,text:`Чтобы ${intent}, открой одноразовую ссылку:\n${actionLink(origin,purpose,token)}\n\nСсылка действует ${lifetime}. Если ты ничего не запрашивал, просто проигнорируй это письмо.`};
}

export function createEmailActions({store,origin,send,log=console.error}) {
  if (typeof send !== 'function') throw new Error('Email sender is required');
  // Validate origin at startup, not in response to a specific user's address.
  actionLink(origin,'reset','x'.repeat(43));
  const pending = new Map();
  const idleWaiters = new Set();
  let active=0, scheduled=false;
  async function deliver(task) {
    const {email,purpose}=task;
    const token=task.token ?? createToken();
    if (purpose==='change-email' || await store.issueEmailAction(email,purpose,token,mailLifetimes[purpose]))
      await send(mailContent(origin,email,purpose,token));
  }
  function pump() {
    scheduled=false;
    for (const [key,task] of pending) {
      if (active >= 3) break;
      if (task.running) continue;
      task.running=true;
      active++;
      deliver(task).catch(() => log('SkillTools email action could not be delivered')).finally(() => {
        pending.delete(key);
        active--;
        if (!pending.size) { for (const resolve of idleWaiters) resolve(); idleWaiters.clear(); }
        else schedule();
      });
    }
  }
  function schedule() {
    if (!scheduled) { scheduled=true; setImmediate(pump); }
  }
  return {
    request(email,purpose) {
      const key=purpose+':'+email;
      if (!pending.has(key) && pending.size < 96) {
        pending.set(key,{email,purpose,running:false});
        schedule();
      }
    },
    requestChange(email,token) {
      const key='change-email:'+token;
      if (!pending.has(key) && pending.size < 96) {
        pending.set(key,{email,token,purpose:'change-email',running:false});
        schedule();
      }
    },
    idle() {
      if (!pending.size) return Promise.resolve();
      return new Promise(resolve => idleWaiters.add(resolve));
    }
  };
}

export async function makeSmtpSender({url:raw,from}) {
  let url;
  try { url=new URL(raw); } catch { throw new Error('Invalid SMTP settings'); }
  if (!['smtp:','smtps:'].includes(url.protocol) || !url.hostname || !['','/'].includes(url.pathname)
    || url.search || url.hash || typeof from !== 'string'
    || !/^[^\s@\x00-\x1f<>]+@[^\s@\x00-\x1f<>]+\.[^\s@\x00-\x1f<>]+$/u.test(from))
    throw new Error('Invalid SMTP settings');
  const secure = url.protocol === 'smtps:';
  const nodemailer = (await import('nodemailer')).default;
  let auth;
  try {
    if (url.username || url.password) auth={user:decodeURIComponent(url.username),pass:decodeURIComponent(url.password)};
  } catch { throw new Error('Invalid SMTP credentials'); }
  const transporter=nodemailer.createTransport({host:url.hostname,port:Number(url.port || (secure?465:587)),
    secure,requireTLS:!secure,auth,disableFileAccess:true,disableUrlAccess:true,connectionTimeout:5000,
    greetingTimeout:5000,socketTimeout:8000,tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'}});
  return message => transporter.sendMail({from,...message});
}
