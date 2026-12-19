import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, Client, signedUp, pool } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.close(); await pool.end(); });

test('sign up, see yourself, sign out, sign back in with username or email', async () => {
  const c = new Client(app.base);
  const r = await c.post('/api/auth/signup', { username: 'Alice', email: 'Alice@Example.com', password: 'longenough1' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.username, 'alice');
  assert.equal(r.body.user.email, 'alice@example.com');
  assert.equal((await c.get('/api/auth/me')).body.user.username, 'alice');
  assert.equal((await c.post('/api/auth/logout')).status, 200);
  assert.equal((await c.get('/api/auth/me')).body.user, null);
  assert.equal((await c.post('/api/auth/login', { username: 'alice', password: 'longenough1' })).status, 200);
  const c2 = new Client(app.base);
  assert.equal((await c2.post('/api/auth/login', { username: 'alice@example.com', password: 'longenough1' })).status, 200);
});

test('rejects bad usernames, short passwords, duplicates', async () => {
  const c = new Client(app.base);
  assert.equal((await c.post('/api/auth/signup', { username: 'a', password: 'longenough1' })).status, 400);
  assert.equal((await c.post('/api/auth/signup', { username: 'bad name', password: 'longenough1' })).status, 400);
  assert.equal((await c.post('/api/auth/signup', { username: 'okname', password: 'short' })).status, 400);
  assert.equal((await c.post('/api/auth/signup', { username: 'okname', email: 'nope', password: 'longenough1' })).status, 400);
  assert.equal((await c.post('/api/auth/signup', { username: 'dupe', email: 'd@x.io', password: 'longenough1' })).status, 201);
  assert.equal((await new Client(app.base).post('/api/auth/signup', { username: 'DUPE', password: 'longenough1' })).status, 409);
  assert.equal((await new Client(app.base).post('/api/auth/signup', { username: 'dupe2', email: 'D@x.io', password: 'longenough1' })).status, 409);
});

test('wrong password is refused and repeated failures are throttled', async () => {
  await signedUp(app.base, 'throttle').then((u) => (globalThis.__t = u.username));
  const c = new Client(app.base);
  for (let i = 0; i < 10; i++) assert.equal((await c.post('/api/auth/login', { username: globalThis.__t, password: 'wrongwrong' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { username: globalThis.__t, password: 'wrongwrong' })).status, 429);
  assert.equal((await c.post('/api/auth/login', { username: globalThis.__t, password: 'password123' })).status, 429);
});

test('protected endpoints need a sign-in', async () => {
  const c = new Client(app.base);
  for (const p of ['/api/libraries', '/api/invites', '/api/devices', '/api/history', '/api/account/sessions']) {
    assert.equal((await c.get(p)).status, 401, p);
  }
  assert.equal((await c.get('/api/downloads')).status, 200);   // the downloads list is public, like plex.tv/downloads
});

test('other sites cannot make requests for you', async () => {
  const c = await signedUp(app.base, 'csrf');
  const r = await c.req('POST', '/api/libraries', { name: 'Evil' }, { headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  assert.equal((await c.get('/api/libraries')).body.libraries.length, 0);
});

test('password change needs the current password and signs out other browsers', async () => {
  const a = await signedUp(app.base, 'pw');
  const b = new Client(app.base);
  await b.post('/api/auth/login', { username: a.username, password: 'password123' });
  assert.equal((await b.get('/api/auth/me')).body.user.username, a.username);
  assert.equal((await a.post('/api/account/password', { currentPassword: 'nope-nope', newPassword: 'brandnew123' })).status, 403);
  assert.equal((await a.post('/api/account/password', { currentPassword: 'password123', newPassword: 'short' })).status, 400);
  assert.equal((await a.post('/api/account/password', { currentPassword: 'password123', newPassword: 'brandnew123' })).status, 200);
  assert.equal((await b.get('/api/auth/me')).body.user, null);          // other browser signed out
  assert.equal((await a.get('/api/auth/me')).body.user.username, a.username);   // this one stays in
  assert.equal((await new Client(app.base).post('/api/auth/login', { username: a.username, password: 'password123' })).status, 401);
  assert.equal((await new Client(app.base).post('/api/auth/login', { username: a.username, password: 'brandnew123' })).status, 200);
});

test('authorized devices: list, sign one out, sign out all others', async () => {
  const a = await signedUp(app.base, 'dev');
  const b = new Client(app.base); await b.post('/api/auth/login', { username: a.username, password: 'password123' });
  const c = new Client(app.base); await c.post('/api/auth/login', { username: a.username, password: 'password123' });
  const list = (await a.get('/api/account/sessions')).body.sessions;
  assert.equal(list.length, 3);
  assert.equal(list.filter((s) => s.current).length, 1);
  const other = list.find((s) => !s.current);
  assert.equal((await a.del(`/api/account/sessions/${list.find((s) => s.current).id}`)).status, 404);   // not this one
  assert.equal((await a.del(`/api/account/sessions/${other.id}`)).status, 200);
  assert.equal((await a.post('/api/account/sessions/sign-out-others')).body.signedOut, 1);
  assert.equal((await a.get('/api/account/sessions')).body.sessions.length, 1);
});

test('profile: change username, change email needs password, clashes are refused', async () => {
  const a = await signedUp(app.base, 'prof');
  const other = await signedUp(app.base, 'prof');
  assert.equal((await a.patch('/api/account', { username: other.username })).status, 409);
  assert.equal((await a.patch('/api/account', { username: 'bad name' })).status, 400);
  assert.equal((await a.patch('/api/account', { email: 'new@example.com' })).status, 403);
  assert.equal((await a.patch('/api/account', { email: 'new@example.com', currentPassword: 'password123' })).status, 200);
  const r = await a.patch('/api/account', { username: `renamed${Date.now() % 100000}` });
  assert.equal(r.status, 200);
  assert.equal((await a.get('/api/auth/me')).body.user.email, 'new@example.com');
});

test('deleting an account needs the password and the username, and removes its libraries', async () => {
  const a = await signedUp(app.base, 'gone');
  const lib = (await a.post('/api/libraries', { name: 'Mine' })).body.library;
  assert.equal((await a.del('/api/account', { password: 'password123', confirm: 'wrong' })).status, 400);
  assert.equal((await a.del('/api/account', { password: 'nope-nope-', confirm: a.username })).status, 403);
  assert.equal((await a.del('/api/account', { password: 'password123', confirm: a.username })).status, 200);
  assert.equal((await a.get('/api/auth/me')).body.user, null);
  const { rowCount } = await pool.query('SELECT 1 FROM libraries WHERE id = $1', [lib.id]);
  assert.equal(rowCount, 0);
  assert.equal((await new Client(app.base).post('/api/auth/login', { username: a.username, password: 'password123' })).status, 401);
});
