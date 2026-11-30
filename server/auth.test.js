import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.js';
import { createApp } from './app.js';

let server, base;
const call = async (method, path, { body, cookie } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, setCookie: res.headers.get('set-cookie'), body: res.status === 204 ? null : await res.json() };
};

before(async () => {
  const app = createApp(openDb(':memory:'), { password: 'segredo-forte' });
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('API exige sessão quando há senha', async () => {
  assert.equal((await call('GET', '/api/exercises')).status, 401);
  assert.equal((await call('POST', '/api/workouts', { body: {} })).status, 401);
  assert.deepEqual((await call('GET', '/api/session')).body, { auth_required: true, authenticated: false });
  assert.equal((await call('GET', '/api/health')).status, 200);
});

test('login, uso da sessão e logout', async () => {
  const bad = await call('POST', '/api/login', { body: { password: 'errada' } });
  assert.equal(bad.status, 401);
  assert.equal(bad.setCookie, null);

  const ok = await call('POST', '/api/login', { body: { password: 'segredo-forte' } });
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /HttpOnly; SameSite=Lax/);
  const cookie = ok.setCookie.split(';')[0];

  assert.equal((await call('GET', '/api/exercises', { cookie })).status, 200);
  assert.equal((await call('GET', '/api/session', { cookie })).body.authenticated, true);

  // cookie adulterado ou vencido não vale
  const [name, value] = cookie.split('=');
  const [exp, sig] = value.split('.');
  assert.equal((await call('GET', '/api/exercises', { cookie: `${name}=${Number(exp) + 1}.${sig}` })).status, 401);
  assert.equal((await call('GET', '/api/exercises', { cookie: `${name}=1.${sig}` })).status, 401);
  assert.equal((await call('GET', '/api/exercises', { cookie: `${name}=lixo` })).status, 401);

  assert.match((await call('POST', '/api/logout', { cookie })).setCookie, /Max-Age=0/);
});

test('bloqueia após muitas tentativas erradas', async () => {
  let last;
  for (let i = 0; i < 11; i++) last = await call('POST', '/api/login', { body: { password: `chute-${i}` } });
  assert.equal(last.status, 429);
  assert.equal((await call('POST', '/api/login', { body: { password: 'segredo-forte' } })).status, 429);
});
