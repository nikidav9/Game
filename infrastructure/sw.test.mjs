import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const origin = 'https://skilltools.test';
const entry = '/assets/index-9876543A.js';
const source = await readFile(new URL('../apps/web/public/sw.js', import.meta.url), 'utf8');

function worker() {
  const handlers = {}, store = new Map(), requested = [];
  let offline = false;
  const self = {
    location: {origin}, clients: {claim: async () => {}}, skipWaiting: async () => {},
    addEventListener(type, cb) { handlers[type] = cb; },
  };
  const caches = {
    open: async () => ({ put: async (path, response) => store.set(path, response.clone()),
      match: async path => store.get(path)?.clone() }),
    keys: async () => [], delete: async () => {},
  };
  const fetch = async req => {
    requested.push(req);
    if (offline) throw new Error('disconnected');
    const path = new URL(req.url).pathname;
    return path === '/index.html' || path === '/'
      ? new Response('<title>SkillTools</title><script src="' + entry + '"></script>', {headers: {'Content-Type': 'text/html'}})
      : new Response(path, {headers: {'Content-Type': 'application/octet-stream'}});
  };
  runInNewContext(source, {self, caches, fetch, Request, Response, URL});
  return {
    store, requested, goOffline() { offline = true; },
    fire(type, request) {
      let response, lifetime;
      handlers[type]({request, waitUntil(p) { lifetime = p; }, respondWith(p) { response = p; }});
      return {response, lifetime};
    },
  };
}

function request(path, {method = 'GET', mode = 'same-origin', headers = {}} = {}) {
  return {url: path.startsWith('http') ? path : origin + path, method, mode, headers: new Headers(headers)};
}

test('installation caches only public shell and keeps cookies out of fetches', async () => {
  const w = worker();
  await w.fire('install').lifetime;
  for (const path of ['/index.html', entry, '/icons/icon-192.png', '/icons/icon-512.png', '/manifest.webmanifest']) {
    assert.ok(w.store.has(path), path);
  }
  assert.ok(w.requested.every(req => req.credentials === 'omit'));
});

test('API, authorized requests, query URLs, and cross-origin resources are not intercepted', async () => {
  const w = worker();
  for (const req of [
    request('/api/v1/me'), request('/api/v1/auth/login', {method: 'POST'}),
    request('/api/v1/worlds', {mode: 'navigate'}), request('/api/v1/worlds/id/advance', {method: 'POST'}),
    request(entry, {headers: {Authorization:'Bearer demo'}}),
    request(entry + '?account=demo'), request('https://other.test' + entry),
  ]) {
    assert.equal(w.fire('fetch', req).response, undefined, req.url);
  }
  assert.equal(w.store.size, 0);
  assert.equal(w.requested.length, 0);
});

test('offline reload can load static index and bundled entry only', async () => {
  const w = worker();
  await w.fire('install').lifetime;
  w.goOffline();
  const nav = w.fire('fetch', request('/', {mode:'navigate'}));
  assert.equal((await nav.response).status, 200);
  assert.ok((await (await w.fire('fetch', request(entry)).response).text()).includes(entry));
  await nav.lifetime;
  assert.equal(w.fire('fetch', request('/api/v1/worlds')).response, undefined);
});
