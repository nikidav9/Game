import {MARKETING_CONFIG_PATH} from './marketing-config.mjs';
import { createServer } from 'node:http';
import { createEdgeContext } from './edge-context.mjs';
import { hashPassword, verifyPassword, createToken } from './password.mjs';
import { Problem } from './problems.mjs';
import { oauthStateAge } from './oauth.mjs';
import { mailLifetimes } from './email-actions.mjs';
import { createTechWorld, jobByTrack, isAltMarketing, isSpecialty, requiresMarketingExperience, readTechDecision, prepareTechAdvance } from './tech.mjs';
const prefix = '/api/v1';
const cookieName = 'skilltools_session';
const sessionAge = 7 * 86400;
const idRegex = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const invalid = (message) => new Problem(400, 'INVALID_INPUT', message);
const unauthorized = () => new Problem(401, 'AUTH_REQUIRED', 'Войди, чтобы продолжить.');
const notFound = () => new Problem(404, 'NOT_FOUND', 'Раздел не найден.');

function readCookieToken(req,name) {
  const match = req.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  const token = match?.slice(name.length + 1);
  return token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? token : null;
}

const sessionToken = req => readCookieToken(req,cookieName);
const oauthCookieName = secure => secure ? '__Host-skilltools_oauth' : 'skilltools_oauth';
function oauthCookie(res,token,secure) {
  const path=secure ? '/' : '/api/v1/auth/oauth';
  res.appendHeader('Set-Cookie', `${oauthCookieName(secure)}=${token}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${token ? oauthStateAge : 0}${secure ? '; Secure' : ''}`);
}

function cookie(res, token, secure) {
  res.appendHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionAge : 0}${secure ? '; Secure' : ''}`);
}

function authorizeOrigin(req, configuredOrigin) {
  const allowed = configuredOrigin ?? `http://${req.headers.host}`;
  if (req.headers.origin !== allowed || req.headers['sec-fetch-site'] === 'cross-site')
    throw new Problem(403, 'BAD_ORIGIN', 'Запрос получен с другого сайта.');
}

function json(res, status, value) {
  res.statusCode = status;
  if (value === undefined) { res.end(); return; }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(value));
}

async function body(req) {
  if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')
    throw new Problem(415, 'BAD_CONTENT_TYPE', 'Передай данные в формате JSON.');
  let size = 0;
  const chunks = [];
  if (Number(req.headers['content-length'] ?? 0) > 16000) throw new Problem(413, 'TOO_LARGE', 'Запрос слишком большой.');
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 16000) throw new Problem(413, 'TOO_LARGE', 'Запрос слишком большой.');
    chunks.push(chunk);
  }
  let parsed;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw invalid('Не удалось прочитать данные.'); }
  if (!object(parsed)) throw invalid('Ожидается объект JSON.');
  return parsed;
}

function validEmail(input) {
  const email = typeof input === 'string' ? input.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@\x00-\x1f<>,";:]+@[^\s@\x00-\x1f<>,";:]+\.[^\s@\x00-\x1f<>,";:]+$/u.test(email) ? email : null;
}
function credentials(data) {
  const email = validEmail(data.email);
  const password = data.password;
  if (!email) throw invalid('Введи корректный адрес электронной почты.');
  assertPassword(password);
  return { email, password };
}
const invalidMailToken = () => new Problem(400,'LINK_INVALID','Ссылка недействительна или устарела. Запроси новую.');

function assertPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 128)
    throw invalid('Пароль должен содержать не менее 8 символов и занимать не больше 128 байт.');
}

function readProfile(value, trackId) {
  const profession = isAltMarketing(trackId) ? 'marketing' : trackId;
  const profile = { name: 'Путешественник', profession, campaign: jobByTrack[trackId] };
  if (value === undefined) return profile;
  if (!object(value)) throw invalid('Профиль героя должен быть объектом.');
  for (const key of ['name','avatar','appearance','hair','hairColor','clothing','goal','level','profession','campaign']) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'string' || value[key].length > 100 || /[\x00-\x1f]/.test(value[key]))
      throw invalid('Проверь настройки героя.');
    if (value[key].trim()) profile[key] = value[key].trim();
  }
  if (profile.profession !== profession || profile.campaign !== jobByTrack[trackId])
    throw invalid('Эта учебная кампания пока не открыта.');
  return profile;
}

function limiter({ maxRequests, windowMs, maxEntries = 10000 }) {
  const entries = new Map();
  return (key) => {
    const now = Date.now();
    const before = entries.get(key);
    if (!before || before.until <= now) {
      if (entries.size >= maxEntries) {
        for (const [k,v] of entries) if (v.until <= now) entries.delete(k);
        if (entries.size >= maxEntries) throw new Problem(429, 'RATE_LIMIT', 'Слишком много запросов. Попробуй позже.');
      }
      entries.set(key, { until: now + windowMs, count: 1 });
      return;
    }
    if (++before.count > maxRequests) throw new Problem(429, 'RATE_LIMIT', 'Слишком много запросов. Попробуй позже.');
  };
}
export function createApi({ store, engine, gradeTech, admin, checkpoints, emailActions, oauth, experience, support, onboarding, moderation, cafeTuning, edgeContext = createEdgeContext(), verificationRequired = false, appOrigin, secureCookies = false, log = console.error }) {
  if (!store || !engine) throw new Error('store and engine are required');
  if (appOrigin && new URL(appOrigin).origin !== appOrigin) throw new Error('APP_ORIGIN must be an origin with no trailing slash');
  if (secureCookies && !appOrigin?.startsWith('https://')) throw new Error('Production requires an HTTPS APP_ORIGIN');
  if (verificationRequired && !emailActions) throw new Error('Email verification requires complete SMTP settings');
  const limitEmail = limiter({ maxRequests: 20, windowMs: 60_000 });
  const limitToken = limiter({ maxRequests: 20, windowMs: 60_000 });
  const limitOAuthStart = limiter({ maxRequests: 12, windowMs: 60_000 });
  const limitOAuthCallback = limiter({ maxRequests: 30, windowMs: 60_000 });
  const limitAuth = limiter({ maxRequests: 15, windowMs: 60_000 });
  const limitAccount = limiter({ maxRequests: 10, windowMs: 60_000 });
  const limitWrites = limiter({ maxRequests: 60, windowMs: 60_000 });
  const limitSensitive = limiter({ maxRequests: 10, windowMs: 60_000 });
  const limitLabAttempts = limiter({ maxRequests: 15, windowMs: 60_000 });
  let activeGraders = 0;
  const safeWorldResult=async (user,result)=>{
    if (experience) {
      await experience.activity(user.id).catch(()=>undefined);
      return experience.sanitize(result);
    }
    return result;
  };
  async function checkLab(userId, trackId, chapterId, source) {
    if (typeof gradeTech !== 'function')
      throw new Problem(503,'GRADER_UNAVAILABLE','Проверка кода недоступна. Попробуй чуть позже.');
    if (activeGraders >= 4)
      throw new Problem(503,'GRADER_BUSY','Проверка кода занята. Попробуй чуть позже.');
    limitLabAttempts(userId);
    activeGraders += 1;
    try {
      return await gradeTech(trackId, chapterId, source);
    } catch (error) {
      if (error?.name === 'GraderUnavailable' || error?.constructor?.name === 'GraderUnavailable')
        throw new Problem(503,'GRADER_UNAVAILABLE','Проверка кода недоступна. Попробуй чуть позже.');
      throw error;
    } finally { activeGraders -= 1; }
  }
  return createServer({ headersTimeout: 8000, requestTimeout: 10_000, maxHeaderSize: 8192 }, async (req, res) => {
    edgeContext.observe(req,res);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, 'http://api.invalid');
      const path = url.pathname;
      const method = req.method;
      if (method === 'GET' && path === prefix + '/health') return json(res, 200, { ok: true });
      if (path === prefix+'/internal'||path.startsWith(prefix+'/internal/')) {
        if (method!=='GET'||!edgeContext.canOperate(req)) throw notFound();
        if (path===prefix+'/internal/readiness') {
          const result=await edgeContext.readiness();
          return json(res,result.ok?200:503,result);
        }
        if (path===prefix+'/internal/metrics') {
          res.setHeader('Content-Type','text/plain; version=0.0.4; charset=utf-8');
          return res.end(edgeContext.metrics());
        }
        throw notFound();
      }
      if (!path.startsWith(prefix + '/')) throw notFound();
      const adminPath = path === prefix + '/admin' || path.startsWith(prefix + '/admin/');
      const supportPatch=path===prefix+'/notifications/preferences'||/^\/support\/inbox\/[^/]+\/status$/.test(path.slice(prefix.length));
      const worldPausePatch=/^\/worlds\/[^/]+\/pause$/.test(path.slice(prefix.length));
      if (method !== 'GET' && method !== 'POST' && method !== 'DELETE' && !((adminPath || path === prefix + '/me/settings' || supportPatch || worldPausePatch) && method === 'PATCH'))
        throw new Problem(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается.');
      if (method !== 'GET') authorizeOrigin(req, appOrigin);
      const relativePath = path.slice(prefix.length);
      if (experience && method === 'GET') {
        const answer = await experience.publicRoute({method,path:relativePath});
        if (answer) {
          if (relativePath.startsWith('/portfolio/public/')) res.setHeader('X-Robots-Tag','noindex, nofollow');
          return json(res,answer.status,answer.data);
        }
      }
      if (method === 'GET' && path === prefix + '/auth/capabilities')
        return json(res,200,{emailActions:Boolean(emailActions),verificationRequired,oauthProviders:oauth?.providers ?? []});
      const oauthRoute=path.slice(prefix.length).match(/^\/auth\/oauth\/(google|github)\/(start|callback)$/);
      if (oauthRoute && oauth) {
        const [,provider,action]=oauthRoute;
        const ip=edgeContext.clientAddress(req);
        if (!oauth.providers.includes(provider)) throw notFound();
        if (method==='POST' && action==='start') {
          limitOAuthStart(ip);
          const started=await oauth.start(provider);
          oauthCookie(res,started.browser,secureCookies);
          return json(res,200,{authorizationUrl:started.authorizationUrl});
        }
        if (method==='GET' && action==='callback') {
          res.setHeader('Referrer-Policy','no-referrer');
          limitOAuthCallback(ip);
          const browser=readCookieToken(req,oauthCookieName(secureCookies));
          const result=await oauth.complete(provider,url.searchParams,browser);
          if (result.consumed) oauthCookie(res,'',secureCookies);
          if (result.token) {
            const previous=sessionToken(req);
            if (previous) await store.deleteSession(previous);
            cookie(res,result.token,secureCookies);
          }
          res.setHeader('Location',oauth.landing(result.outcome));
          return json(res,303);
        }
      }
      if (method === 'POST' && (path === prefix + '/auth/forgot-password' || path === prefix + '/auth/resend-verification')) {
        limitEmail(edgeContext.clientAddress(req));
        const email = validEmail((await body(req)).email);
        if (email) emailActions?.request(email,path.endsWith('/forgot-password') ? 'reset' : 'verify');
        return json(res,202,{accepted:true});
      }
      if (method === 'POST' && (path === prefix + '/auth/verify-email' || path === prefix + '/auth/reset-password')) {
        limitToken(edgeContext.clientAddress(req));
        const {token,newPassword} = await body(req);
        if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalidMailToken();
        const reset = path.endsWith('/reset-password');
        if (reset) {
          assertPassword(newPassword);
          if (!await store.hasEmailAction(token,'reset')) throw invalidMailToken();
          await store.consumeEmailAction(token,'reset',await hashPassword(newPassword));
          cookie(res,'',secureCookies);
        } else await store.consumeEmailAction(token,'verify');
        return json(res,204);
      }
      if (method === 'POST' && (path === prefix + '/auth/register' || path === prefix + '/auth/login')) {
        limitAuth(edgeContext.clientAddress(req));
        const { email, password } = credentials(await body(req));
        limitAccount(email);
        const token = createToken();
        const expiry = new Date(Date.now() + sessionAge * 1000);
        let user;
        if (path.endsWith('/register')) {
          user = await store.createUser(email, await hashPassword(password), token, expiry);
          emailActions?.request(email,'verify');
        } else {
          const knownUser = await store.userByEmail(email);
          const valid = await verifyPassword(password, knownUser?.password_hash);
          if (!knownUser || !valid) throw new Problem(401, 'BAD_CREDENTIALS', 'Неверный адрес или пароль.');
          user = { id: knownUser.id, email: knownUser.email };
          await store.createSession(user.id, token, expiry, knownUser.password_hash);
        }
        const previousToken = sessionToken(req);
        if (previousToken) await store.deleteSession(previousToken);
        cookie(res, token, secureCookies);
        return json(res, path.endsWith('/register') ? 201 : 200, user);
      }
      const token = sessionToken(req);
      if (method === 'POST' && path === prefix + '/auth/logout') {
        if (token) await store.deleteSession(token);
        if (oauth) oauthCookie(res,'',secureCookies);
        cookie(res, '', secureCookies);
        return json(res, 204);
      }
      const user = token ? await store.userBySession(token) : null;
      if (!user) throw unauthorized();
      if (method !== 'GET') limitWrites(user.id);
      if (support && /^\/(?:support|notifications)(?:\/|$)/.test(relativePath)) {
        const hasBody=(method==='POST'||method==='PATCH')&&(Number(req.headers['content-length']??0)>0||req.headers['transfer-encoding']);
        const answer=await support.handle({user,method,path:relativePath,query:url.searchParams,body:hasBody?await body(req):{}});
        if(!answer)throw notFound();
        return json(res,answer.status,answer.data);
      }
      if (moderation && moderation.applies(method,relativePath)) await moderation.assertAllowed(user.id);
      if (moderation && method==='GET' && relativePath==='/me/game-restriction') return json(res,200,await moderation.own(user.id));
      if (moderation && moderation.matches(relativePath)) {
        const answer=await moderation.handle({user,method,path:relativePath,body:method==='POST'?await body(req):{}});
        if(!answer)throw notFound();
        return json(res,answer.status,answer.data);
      }
      if (cafeTuning && relativePath === MARKETING_CONFIG_PATH) {
        return json(res,200,await cafeTuning.handle({user,method,body:method==='PATCH'?await body(req):undefined}));
      }
      if (adminPath && admin) {
        const hasBody = (method === 'POST' || method === 'PATCH')
          && (Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding']);
        const answer = await admin.handle({user,method,path:path.slice(prefix.length),body:hasBody ? await body(req) : {}});
        if (!answer) throw notFound();
        return json(res,answer.status,answer.data);
      }
      if (method === 'GET' && path === prefix + '/me')
        return json(res,200,{id:user.id,email:user.email,emailVerified:Boolean(user.email_verified_at),verificationRequired});
      if (method === 'GET' && path === prefix + '/auth/sessions')
        return json(res,200,await store.listSessions(user.id,token));
      const sessionRoute = path.slice(prefix.length).match(/^\/auth\/sessions\/([^/]+)$/);
      if (method === 'DELETE' && sessionRoute && idRegex.test(sessionRoute[1])) {
        if (await store.revokeSession(user.id,sessionRoute[1],token)) cookie(res,'',secureCookies);
        return json(res,204);
      }
      if (method === 'POST' && path === prefix + '/me/export') {
        limitSensitive(user.id);
        const account=await store.exportAccount(user.id);
        const exported=experience ? {...experience.sanitize(account),...await experience.exported(user.id)} : account;
        return json(res,200,support?{...exported,...await support.exported(user.id)}:exported);
      }
      if (method === 'POST' && path === prefix + '/auth/change-email') {
        limitSensitive(user.id);
        if (typeof emailActions?.requestChange !== 'function')
          throw new Problem(503,'EMAIL_ACTION_UNAVAILABLE','Отправка письма сейчас недоступна.');
        const {currentPassword,newEmail:inputEmail}=await body(req);
        assertPassword(currentPassword);
        const newEmail=validEmail(inputEmail);
        if(!newEmail)throw invalid('Введи корректный новый адрес почты.');
        const knownUser=await store.userByEmail(user.email);
        if(!await verifyPassword(currentPassword,knownUser?.password_hash)||knownUser?.id!==user.id)
          throw new Problem(401,'BAD_CURRENT_PASSWORD','Текущий пароль неверен.');
        const linkToken=createToken();
        if(await store.issueEmailChange(user.id,newEmail,knownUser.password_hash,token,linkToken,mailLifetimes['change-email']))
          emailActions.requestChange(newEmail,linkToken);
        return json(res,202,{accepted:true});
      }
      if (method === 'POST' && path === prefix + '/auth/confirm-email-change') {
        limitToken(edgeContext.clientAddress(req));
        const {token:linkToken}=await body(req);
        if(typeof linkToken!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(linkToken))throw invalidMailToken();
        await store.confirmEmailChange(user.id,token,linkToken);
        if(oauth)oauthCookie(res,'',secureCookies);
        cookie(res,'',secureCookies);
        return json(res,204);
      }
      if ((method === 'POST' && path === prefix + '/auth/change-password') || (method === 'DELETE' && path === prefix + '/me')) {
        limitSensitive(user.id);
        const {currentPassword,newPassword} = await body(req);
        assertPassword(currentPassword);
        const change = method === 'POST';
        if (change) {
          assertPassword(newPassword);
          if (currentPassword === newPassword) throw invalid('Новый пароль должен отличаться от текущего.');
        }
        const knownUser = await store.userByEmail(user.email);
        if (!await verifyPassword(currentPassword,knownUser?.password_hash) || knownUser?.id !== user.id)
          throw new Problem(401,'BAD_CURRENT_PASSWORD','Текущий пароль неверен.');
        if (change) {
          const newToken = createToken();
          const expiry = new Date(Date.now() + sessionAge * 1000);
          await store.changePassword(user.id,knownUser.password_hash,await hashPassword(newPassword),newToken,expiry);
          cookie(res,newToken,secureCookies);
        } else {
          await store.deleteAccount(user.id,knownUser.password_hash);
          cookie(res,'',secureCookies);
        }
        return json(res,204);
      }
      if (experience && (/^\/(?:learning|portfolio)(?:\/|$)/.test(relativePath) || ['/me/entitlements','/me/entitlements/pro-preview','/me/settings','/me/skills','/me/progress','/me/achievements'].includes(relativePath))) {
        const noBody=relativePath==='/me/entitlements/pro-preview'&&!(Number(req.headers['content-length']??0)>0)&&!req.headers['transfer-encoding'];
        const answer=await experience.authRoute({user,method,path:relativePath,body:(method==='POST'||method==='PATCH')&&!noBody?await body(req):{}});
        if (!answer) throw notFound();
        return json(res,answer.status,answer.data);
      }
      const worldsPath = relativePath === '/worlds' || relativePath.startsWith('/worlds/');
      if (worldsPath && verificationRequired && !user.email_verified_at)
        throw new Problem(403,'EMAIL_NOT_VERIFIED','Подтверди почту, чтобы открыть свой игровой мир.');
      if (checkpoints && /^\/worlds\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/(?:snapshots|restore)$/i.test(relativePath)) {
        const answer = await checkpoints({user,method,path:relativePath,body:method === 'POST' ? await body(req) : {}});
        if (!answer) throw notFound();
        return json(res,answer.status,experience ? experience.sanitize(answer.data) : answer.data);
      }
      if (method === 'GET' && path === prefix + '/worlds') {
        const worlds=await store.listWorlds(user.id);
        return json(res,200,experience?experience.sanitize(worlds):worlds);
      }
      if (method === 'POST' && path === prefix + '/worlds') {
        const input = await body(req);
        const { profile: profileInput, trackId = 'marketing', revisionId, demoChoice } = input;
        if (demoChoice!==undefined) {
          if(trackId!=='marketing'||Object.keys(input).some(key=>!['trackId','profile','demoChoice'].includes(key)))
            throw invalid('Демо можно перенести только в кофейню, без сохранения данных симуляции из браузера.');
          if(!onboarding)throw new Problem(503,'DEMO_TRANSFER_UNAVAILABLE','Перенос демо сейчас недоступен.');
          const profile=readProfile(profileInput,'marketing');
          return json(res,201,await safeWorldResult(user,await onboarding.transferCafe(user.id,profile,demoChoice)));
        }
        if (trackId==='authored'&&experience) return json(res,201,await safeWorldResult(user,await experience.startAuthored(user.id,revisionId,profileInput)));
        if (typeof trackId !== 'string' || !Object.hasOwn(jobByTrack,trackId)) throw invalid('Профессия пока недоступна.');
        const profile = readProfile(profileInput, trackId);
        if (requiresMarketingExperience(trackId) && !await store.hasAdvancedMarketingEligibility(user.id))
          throw new Problem(403,'CAMPAIGN_LOCKED','Чтобы открыть эту вакансию, дойди до пятой главы кофейни «Зерно» и сыграй хотя бы четыре недели или заверши кампанию.');
        let state;
        if (trackId === 'marketing') {
          const live = cafeTuning ? await cafeTuning.current() : null;
          state = live ? {...engine.initialWorld(live.config),marketingConfigVersion:live.version} : engine.initialWorld();
        }
        else if (isAltMarketing(trackId)) {
          const {createMarketingWorld} = await import('../../../packages/marketing-worlds/index.mjs');
          state = createMarketingWorld(trackId);
        } else if (isSpecialty(trackId)) {
          const {createSpecialtyWorld}=await import('../../../packages/specialty-worlds/index.mjs');
          state=createSpecialtyWorld(trackId);
        } else state = createTechWorld(trackId);
        return json(res,201,await safeWorldResult(user,await store.createWorld(user.id,profile,state)));
      }
      const worldRoute = path.slice(prefix.length).match(/^\/worlds\/([^/]+)(?:\/(state|advance|pause))?$/);
      if (worldRoute && idRegex.test(worldRoute[1])) {
        if (method === 'GET' && (!worldRoute[2] || worldRoute[2] === 'state')) {
          const world=await store.getWorld(user.id,worldRoute[1]);
          return json(res,200,experience?experience.sanitize(world):world);
        }
        if (method === 'PATCH' && worldRoute[2] === 'pause') {
          const input=await body(req);
          const {paused,expectedVersion}=input;
          if(Object.keys(input).some(key=>key!=='paused'&&key!=='expectedVersion')||typeof paused!=='boolean'
            ||!Number.isSafeInteger(expectedVersion)||expectedVersion<0||expectedVersion>2147483646)
            throw invalid('Укажи новое состояние паузы и актуальную версию мира.');
          const world=await store.setWorldPaused(user.id,worldRoute[1],expectedVersion,paused);
          return json(res,200,experience?experience.sanitize(world):world);
        }
        if (method === 'POST' && worldRoute[2] === 'advance') {
          const { expectedVersion, idempotencyKey, decision } = await body(req);
          if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion > 2147483646)
            throw invalid('Укажи актуальную версию мира.');
          if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey))
            throw invalid('Некорректный ключ запроса.');
          if (!object(decision)) throw invalid('Нужно указать решение.');
          const worldId = worldRoute[1];
          const identified = await store.getWorld(user.id, worldId);
          const trackId = identified.state.trackId;
          if(trackId==='authored'&&experience){
            const evaluate=await experience.prepareAuthoredEvaluation(identified.state.revisionId,decision);
            return json(res,200,await safeWorldResult(user,await store.advanceWorld(user.id,worldId,expectedVersion,idempotencyKey,decision,evaluate)));
          }
          if (trackId && (isAltMarketing(trackId)||isSpecialty(trackId))) {
            const action = readTechDecision(decision);
            if (action.source !== undefined) throw invalid('Для этого эпизода требуется только рабочее решение.');
            const advance=isSpecialty(trackId)
              ? (await import('../../../packages/specialty-worlds/index.mjs')).advanceSpecialtyWorld
              : (await import('../../../packages/marketing-worlds/index.mjs')).advanceMarketingWorld;
            const evaluate = (state,input) => {
              try { return advance(state,input); }
              catch (error) {
                if (error instanceof RangeError || error instanceof TypeError)
                  throw invalid(String(error.message).slice(0,250));
                throw error;
              }
            };
            return json(res,200,await safeWorldResult(user,await store.advanceWorld(user.id,worldId,expectedVersion,idempotencyKey,action.receipt,evaluate)));
          }
          if (trackId && trackId !== 'marketing') {
            const action = readTechDecision(decision);
            const { world, replay } = await store.readAdvance(user.id, worldId, expectedVersion, idempotencyKey, action.receipt);
            if (replay) return json(res, 200, replay);
            const next = await prepareTechAdvance(world.state, action, (...args) => checkLab(user.id, ...args));
            // The checked version cannot be overwritten by a concurrent turn.
            // Recheck the receipt and lock/commit only here, after the grader exits.
            return json(res,200,await safeWorldResult(user,await store.advanceWorld(user.id,worldId,expectedVersion,idempotencyKey,action.receipt,()=>next)));
          }
          const evaluate = (state, input) => {
            try { return engine.advanceWorld(state, input); }
            catch (err) {
              if (err?.code === 'WORLD_INVALID_DECISION' || err instanceof RangeError || err instanceof TypeError)
                throw invalid(String(err.message).slice(0, 250));
              throw err;
            }
          };
          return json(res,200,await safeWorldResult(user,await store.advanceWorld(user.id,worldId,expectedVersion,idempotencyKey,decision,evaluate)));
        }
      }
      throw notFound();
    } catch (error) {
      if (error instanceof Problem) return json(res, error.status, { ...error.details, code: error.code, error: error.message });
      log(`Unhandled API error (${error?.name ?? 'unknown'})`);
      return json(res, 500, { code: 'INTERNAL', error: 'Ошибка сервера. Попробуй ещё раз.' });
    }
  });
}
