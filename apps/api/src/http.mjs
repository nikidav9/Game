import { createServer } from 'node:http';
import { hashPassword, verifyPassword, createToken } from './password.mjs';
import { Problem } from './problems.mjs';
const prefix = '/api/v1';
const cookieName = 'skilltools_session';
const sessionAge = 7 * 86400;
const idRegex = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const invalid = (message) => new Problem(400, 'INVALID_INPUT', message);
const unauthorized = () => new Problem(401, 'AUTH_REQUIRED', 'Войди, чтобы продолжить.');
const notFound = () => new Problem(404, 'NOT_FOUND', 'Раздел не найден.');

function sessionToken(req) {
  const match = req.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='));
  const token = match?.slice(cookieName.length + 1);
  return token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? token : null;
}

function cookie(res, token, secure) {
  res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionAge : 0}${secure ? '; Secure' : ''}`);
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

function credentials(data) {
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  const password = data.password;
  if (email.length > 254 || !/^[^\s@\x00-\x1f]+@[^\s@\x00-\x1f]+\.[^\s@\x00-\x1f]+$/u.test(email))
    throw invalid('Введи корректный адрес электронной почты.');
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 128)
    throw invalid('Пароль должен содержать не менее 8 символов и занимать не больше 128 байт.');
  return { email, password };
}

function readProfile(value) {
  const profile = { name: 'Путешественник', profession: 'marketing', campaign: 'cafe' };
  if (value === undefined) return profile;
  if (!object(value)) throw invalid('Профиль героя должен быть объектом.');
  for (const key of ['name','avatar','appearance','hair','hairColor','clothing','goal','level','profession','campaign']) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'string' || value[key].length > 100 || /[\x00-\x1f]/.test(value[key]))
      throw invalid('Проверь настройки героя.');
    if (value[key].trim()) profile[key] = value[key].trim();
  }
  if (profile.profession !== 'marketing' || profile.campaign !== 'cafe')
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
export function createApi({ store, engine, appOrigin, secureCookies = false, log = console.error }) {
  if (!store || !engine) throw new Error('store and engine are required');
  if (appOrigin && new URL(appOrigin).origin !== appOrigin) throw new Error('APP_ORIGIN must be an origin with no trailing slash');
  if (secureCookies && !appOrigin?.startsWith('https://')) throw new Error('Production requires an HTTPS APP_ORIGIN');
  const limitAuth = limiter({ maxRequests: 15, windowMs: 60_000 });
  const limitAccount = limiter({ maxRequests: 10, windowMs: 60_000 });
  const limitWrites = limiter({ maxRequests: 60, windowMs: 60_000 });
  return createServer({ headersTimeout: 8000, requestTimeout: 10_000, maxHeaderSize: 8192 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, 'http://api.invalid');
      const path = url.pathname;
      const method = req.method;
      if (method === 'GET' && path === prefix + '/health') return json(res, 200, { ok: true });
      if (!path.startsWith(prefix + '/')) throw notFound();
      if (method !== 'GET' && method !== 'POST') throw new Problem(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается.');
      if (method === 'POST') authorizeOrigin(req, appOrigin);
      if (method === 'POST' && (path === prefix + '/auth/register' || path === prefix + '/auth/login')) {
        limitAuth(req.socket.remoteAddress ?? 'unknown');
        const { email, password } = credentials(await body(req));
        limitAccount(email);
        const token = createToken();
        const expiry = new Date(Date.now() + sessionAge * 1000);
        let user;
        if (path.endsWith('/register')) {
          user = await store.createUser(email, await hashPassword(password), token, expiry);
        } else {
          const knownUser = await store.userByEmail(email);
          const valid = await verifyPassword(password, knownUser?.password_hash);
          if (!knownUser || !valid) throw new Problem(401, 'BAD_CREDENTIALS', 'Неверный адрес или пароль.');
          user = { id: knownUser.id, email: knownUser.email };
          await store.createSession(user.id, token, expiry);
        }
        const previousToken = sessionToken(req);
        if (previousToken) await store.deleteSession(previousToken);
        cookie(res, token, secureCookies);
        return json(res, path.endsWith('/register') ? 201 : 200, user);
      }
      const token = sessionToken(req);
      if (method === 'POST' && path === prefix + '/auth/logout') {
        if (token) await store.deleteSession(token);
        cookie(res, '', secureCookies);
        return json(res, 204);
      }
      const user = token ? await store.userBySession(token) : null;
      if (!user) throw unauthorized();
      if (method === 'POST') limitWrites(user.id);
      if (method === 'GET' && path === prefix + '/me') return json(res, 200, user);
      if (method === 'GET' && path === prefix + '/worlds') return json(res, 200, await store.listWorlds(user.id));
      if (method === 'POST' && path === prefix + '/worlds') {
        const profile = readProfile((await body(req)).profile);
        return json(res, 201, await store.createWorld(user.id, profile, engine.initialWorld()));
      }
      const worldRoute = path.slice(prefix.length).match(/^\/worlds\/([^/]+)(?:\/(state|advance))?$/);
      if (worldRoute && idRegex.test(worldRoute[1])) {
        if (method === 'GET' && (!worldRoute[2] || worldRoute[2] === 'state'))
          return json(res, 200, await store.getWorld(user.id, worldRoute[1]));
        if (method === 'POST' && worldRoute[2] === 'advance') {
          const { expectedVersion, idempotencyKey, decision } = await body(req);
          if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion > 2147483646)
            throw invalid('Укажи актуальную версию мира.');
          if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey))
            throw invalid('Некорректный ключ запроса.');
          if (!object(decision)) throw invalid('Нужно указать решение.');
          const evaluate = (state, input) => {
            try { return engine.advanceWorld(state, input); }
            catch (err) {
              if (err?.code === 'WORLD_INVALID_DECISION' || err instanceof RangeError || err instanceof TypeError)
                throw invalid(String(err.message).slice(0, 250));
              throw err;
            }
          };
          return json(res, 200, await store.advanceWorld(user.id, worldRoute[1], expectedVersion, idempotencyKey, decision, evaluate));
        }
      }
      throw notFound();
    } catch (error) {
      if (error instanceof Problem) return json(res, error.status, { code: error.code, error: error.message });
      log(`Unhandled API error (${error?.name ?? 'unknown'})`);
      return json(res, 500, { code: 'INTERNAL', error: 'Ошибка сервера. Попробуй ещё раз.' });
    }
  });
}
