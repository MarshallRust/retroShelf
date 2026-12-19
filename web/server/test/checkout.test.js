import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, signedUp, libraryWithGame, shareWith, pool } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.close(); await pool.end(); });

test('one copy: second person is refused, joins the waitlist, and gets the copy when it is returned', async () => {
  const owner = await signedUp(app.base, 'co');
  const a = await signedUp(app.base, 'a');
  const b = await signedUp(app.base, 'b');
  const c = await signedUp(app.base, 'c');
  const { lib, game } = await libraryWithGame(owner, { copies: 1 });
  for (const u of [a, b, c]) await shareWith(owner, u, lib);

  const first = await a.post(`/api/games/${game.id}/checkout`);
  assert.equal(first.status, 201);
  assert.equal(first.body.game.available, 0);
  assert.equal((await a.post(`/api/games/${game.id}/checkout`)).status, 200);          // asking twice is harmless
  const full = await b.post(`/api/games/${game.id}/checkout`);
  assert.equal(full.status, 409);
  assert.equal(full.body.canWait, true);
  assert.equal((await b.post(`/api/games/${game.id}/waitlist`)).body.game.myWaitPosition, 1);
  assert.equal((await c.post(`/api/games/${game.id}/waitlist`)).body.game.myWaitPosition, 2);
  assert.equal((await a.post(`/api/games/${game.id}/waitlist`)).status, 409);          // you hold it already

  // a returns: b is next in line and now holds it automatically; c moves up.
  const loan = first.body.game.myLoan;
  assert.equal((await b.post(`/api/loans/${loan.id}/return`)).status, 404);            // not b's loan
  assert.equal((await a.post(`/api/loans/${loan.id}/return`)).status, 200);
  const forB = (await b.get(`/api/games/${game.id}`)).body.game;
  assert.ok(forB.myLoan);
  assert.equal(forB.available, 0);
  const forC = (await c.get(`/api/games/${game.id}`)).body.game;
  assert.equal(forC.myLoan, null);
  assert.equal(forC.myWaitPosition, 1);
  // c leaves the waitlist.
  assert.equal((await c.del(`/api/games/${game.id}/waitlist`)).body.game.myWaitPosition, null);
});

test('the last copy cannot be taken twice at once', async () => {
  const owner = await signedUp(app.base, 'race');
  const { lib, game } = await libraryWithGame(owner, { copies: 3 });
  const people = [];
  for (let i = 0; i < 10; i++) { const u = await signedUp(app.base, 'r'); await shareWith(owner, u, lib); people.push(u); }
  const results = await Promise.all(people.map((u) => u.post(`/api/games/${game.id}/checkout`)));
  assert.equal(results.filter((r) => r.status === 201).length, 3);
  assert.equal(results.filter((r) => r.status === 409).length, 7);
  const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM loans WHERE game_id = $1 AND returned_at IS NULL', [game.id]);
  assert.equal(n, 3);
});

test('an expired loan frees the copy and the waiting person gets it', async () => {
  const owner = await signedUp(app.base, 'exp');
  const a = await signedUp(app.base, 'ea');
  const b = await signedUp(app.base, 'eb');
  const { lib, game } = await libraryWithGame(owner, { copies: 1 });
  await shareWith(owner, a, lib); await shareWith(owner, b, lib);
  await a.post(`/api/games/${game.id}/checkout`);
  await b.post(`/api/games/${game.id}/waitlist`);
  await pool.query("UPDATE loans SET due_at = now() - interval '1 minute' WHERE game_id = $1", [game.id]);
  assert.ok((await b.get(`/api/games/${game.id}`)).body.game.myLoan);
  assert.equal((await a.get(`/api/games/${game.id}`)).body.game.myLoan, null);
});

test('more copies serve the waitlist; removing a member gives their copy back', async () => {
  const owner = await signedUp(app.base, 'more');
  const a = await signedUp(app.base, 'ma');
  const b = await signedUp(app.base, 'mb');
  const { lib, game } = await libraryWithGame(owner, { copies: 1 });
  await shareWith(owner, a, lib); await shareWith(owner, b, lib);
  await a.post(`/api/games/${game.id}/checkout`);
  await b.post(`/api/games/${game.id}/waitlist`);
  assert.equal((await owner.patch(`/api/games/${game.id}`, { copies: 2 })).body.game.available, 0);
  assert.ok((await b.get(`/api/games/${game.id}`)).body.game.myLoan);       // second copy went to b
  await owner.patch(`/api/games/${game.id}`, { copies: 1 });
  await b.post(`/api/loans/${(await b.get(`/api/games/${game.id}`)).body.game.myLoan.id}/return`);
  await b.post(`/api/games/${game.id}/waitlist`);
  assert.equal((await owner.del(`/api/libraries/${lib.id}/members/${a.id}`)).status, 200);
  assert.ok((await b.get(`/api/games/${game.id}`)).body.game.myLoan);       // a's copy came back, b was next
});

test('devices and play: request, session, history, hours, return', async () => {
  const owner = await signedUp(app.base, 'pl');
  const other = await signedUp(app.base, 'plo');
  const { lib, game } = await libraryWithGame(owner, { copies: 1 });
  await shareWith(owner, other, lib);
  const dev = await owner.post('/api/devices', { name: 'Living room PC', platform: 'windows' });
  assert.equal(dev.status, 201);
  assert.match(dev.body.token, /^rsd_/);
  const otherDev = (await other.post('/api/devices', { name: 'Other PC' })).body.device;

  assert.equal((await owner.post(`/api/games/${game.id}/play`, {})).status, 404);                          // no device chosen
  assert.equal((await owner.post(`/api/games/${game.id}/play`, { deviceId: otherDev.id })).status, 404);   // someone else's computer
  const played = await owner.post(`/api/games/${game.id}/play`, { deviceId: dev.body.device.id });
  assert.equal(played.status, 201);
  assert.equal(played.body.request.status, 'pending');
  assert.ok(played.body.game.myLoan);
  assert.equal((await other.post(`/api/games/${game.id}/play`, { deviceId: otherDev.id })).status, 409);   // the only copy is out

  const h1 = (await owner.get('/api/history')).body;
  assert.equal(h1.playingNow.length, 1);
  assert.equal(h1.continuePlaying[0].title, 'Test Game');

  // Make the session look like it ran for 90 minutes, then stop.
  await pool.query("UPDATE play_sessions SET started_at = now() - interval '90 minutes' WHERE user_id = $1", [owner.id]);
  assert.equal((await owner.post(`/api/launch-requests/${played.body.request.id}/stop`)).status, 200);
  const h2 = (await owner.get('/api/history')).body;
  assert.equal(h2.playingNow.length, 0);
  assert.ok(Math.abs(h2.totals[0].seconds - 5400) < 5);
  assert.equal(h2.totals[0].sessions, 1);
  // Stopping does not return the copy; the return button does.
  const loanId = (await owner.get(`/api/games/${game.id}`)).body.game.myLoan.id;
  assert.equal((await owner.post(`/api/loans/${loanId}/return`)).status, 200);
  assert.equal((await other.post(`/api/games/${game.id}/play`, { deviceId: otherDev.id })).status, 201);
  assert.equal((await owner.get('/api/devices')).body.devices.length, 1);
  assert.equal((await other.del(`/api/devices/${dev.body.device.id}`)).status, 404);
  assert.equal((await owner.del(`/api/devices/${dev.body.device.id}`)).status, 200);
});

test('launcher API: device token sees only its own pending requests and reports progress', async () => {
  const owner = await signedUp(app.base, 'lnch');
  const { game } = await libraryWithGame(owner, { copies: 2 });
  const d1 = (await owner.post('/api/devices', { name: 'One' })).body;
  const d2 = (await owner.post('/api/devices', { name: 'Two' })).body;
  await owner.post(`/api/games/${game.id}/play`, { deviceId: d1.device.id });
  const call = (token, method, path, body) => fetch(app.base + path, {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.equal((await call('rsd_wrong', 'GET', '/api/launcher/pending')).status, 401);
  assert.equal((await call(d2.token, 'GET', '/api/launcher/pending')).body.requests.length, 0);
  const pending = (await call(d1.token, 'GET', '/api/launcher/pending')).body.requests;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].console, 'nes');
  assert.equal((await call(d2.token, 'POST', `/api/launcher/requests/${pending[0].id}`, { status: 'started' })).status, 404);
  assert.equal((await call(d1.token, 'POST', `/api/launcher/requests/${pending[0].id}`, { status: 'started' })).status, 200);
  assert.equal((await call(d1.token, 'GET', '/api/launcher/pending')).body.requests.length, 0);
  assert.equal((await call(d1.token, 'POST', `/api/launcher/requests/${pending[0].id}`, { status: 'done' })).status, 200);
  assert.equal((await owner.get('/api/history')).body.playingNow.length, 0);
  assert.notEqual((await owner.get('/api/devices')).body.devices.find((d) => d.name === 'One').lastSeenAt, null);
});
