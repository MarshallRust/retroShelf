import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, Client, signedUp, libraryWithGame, shareWith, pool } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.close(); await pool.end(); });

test('sharing: invite by username, accept, decline, remove, leave', async () => {
  const owner = await signedUp(app.base, 'owner');
  const pal = await signedUp(app.base, 'pal');
  const stranger = await signedUp(app.base, 'stranger');
  const { lib, game } = await libraryWithGame(owner);

  // Nobody else can see it yet.
  assert.equal((await pal.get(`/api/libraries/${lib.id}`)).status, 404);
  assert.equal((await pal.get(`/api/libraries/${lib.id}/games`)).status, 404);
  assert.equal((await pal.get(`/api/games/${game.id}`)).status, 404);

  assert.equal((await owner.post(`/api/libraries/${lib.id}/invites`, { username: 'nobody-here' })).status, 404);
  assert.equal((await owner.post(`/api/libraries/${lib.id}/invites`, { username: owner.username })).status, 400);
  assert.equal((await pal.post(`/api/libraries/${lib.id}/invites`, { username: stranger.username })).status, 404);   // not a member: no hint it exists
  assert.equal((await owner.post(`/api/libraries/${lib.id}/invites`, { username: pal.username.toUpperCase() })).status, 201);
  assert.equal((await owner.post(`/api/libraries/${lib.id}/invites`, { username: pal.username })).status, 409);

  // An invite is not access.
  assert.equal((await pal.get(`/api/libraries/${lib.id}`)).status, 404);
  assert.equal((await pal.get('/api/auth/me')).body.pendingInvites, 1);
  const inv = (await pal.get('/api/invites')).body.invites[0];
  assert.equal(inv.name, 'Test Library');
  assert.equal(inv.owner, owner.username);
  assert.equal((await stranger.patch(`/api/invites/${inv.id}`, { action: 'accept' })).status, 404);   // someone else's invite
  assert.equal((await pal.patch(`/api/invites/${inv.id}`, { action: 'maybe' })).status, 400);

  // Decline clears it, and the owner can ask again.
  assert.equal((await pal.patch(`/api/invites/${inv.id}`, { action: 'decline' })).status, 200);
  assert.equal((await pal.get('/api/invites')).body.invites.length, 0);
  assert.equal((await pal.get(`/api/libraries/${lib.id}`)).status, 404);
  await shareWith(owner, pal, lib);

  assert.equal((await pal.get(`/api/libraries/${lib.id}`)).body.library.role, 'member');
  assert.equal((await pal.get(`/api/libraries/${lib.id}/games`)).body.games.length, 1);
  assert.equal((await pal.get('/api/libraries')).body.libraries.length, 1);
  assert.equal((await owner.get(`/api/libraries/${lib.id}/members`)).body.members.length, 2);

  // Members cannot manage the library.
  assert.equal((await pal.patch(`/api/libraries/${lib.id}`, { name: 'Mine now' })).status, 403);
  assert.equal((await pal.post(`/api/libraries/${lib.id}/games`, { title: 'X', console: 'nes' })).status, 403);
  assert.equal((await pal.patch(`/api/games/${game.id}`, { title: 'X' })).status, 403);
  assert.equal((await pal.del(`/api/games/${game.id}`)).status, 403);
  assert.equal((await pal.get(`/api/libraries/${lib.id}/stats`)).status, 403);
  assert.equal((await pal.del(`/api/libraries/${lib.id}/members/${owner.id}`)).status, 403);
  assert.equal((await pal.del(`/api/libraries/${lib.id}`, { confirm: 'delete' })).status, 403);

  // Owner removes, then the person can rejoin, then leaves on their own.
  assert.equal((await owner.del(`/api/libraries/${lib.id}/members/${pal.id}`)).status, 200);
  assert.equal((await pal.get(`/api/libraries/${lib.id}`)).status, 404);
  await shareWith(owner, pal, lib);
  assert.equal((await pal.del(`/api/libraries/${lib.id}/members/${pal.id}`)).status, 200);
  assert.equal((await pal.get(`/api/libraries/${lib.id}`)).status, 404);
  assert.equal((await owner.del(`/api/libraries/${lib.id}/members/${owner.id}`)).status, 400);
});

test('anyone can create their own library and invite the first person (what the professor does)', async () => {
  const prof = await signedUp(app.base, 'professor');
  const student = await signedUp(app.base, 'student');
  const lib = (await prof.post('/api/libraries', { name: "Prof's shelf", description: 'Office hours games' })).body.library;
  assert.equal(lib.role, 'owner');
  assert.equal((await prof.post(`/api/libraries/${lib.id}/games`, { title: 'Pong', console: 'nes', copies: 3, year: 1972 })).status, 201);
  assert.equal((await prof.post(`/api/libraries/${lib.id}/invites`, { username: student.username })).status, 201);
  await student.patch(`/api/invites/${(await student.get('/api/invites')).body.invites[0].id}`, { action: 'accept' });
  const games = (await student.get(`/api/libraries/${lib.id}/games`)).body.games;
  assert.equal(games[0].title, 'Pong');
});

test('validation on libraries and games', async () => {
  const o = await signedUp(app.base, 'valid');
  assert.equal((await o.post('/api/libraries', { name: '' })).status, 400);
  assert.equal((await o.post('/api/libraries', { name: 'x'.repeat(61) })).status, 400);
  const lib = (await o.post('/api/libraries', { name: 'ok' })).body.library;
  const g = `/api/libraries/${lib.id}/games`;
  assert.equal((await o.post(g, { title: '', console: 'nes' })).status, 400);
  assert.equal((await o.post(g, { title: 'A', console: 'dreamcast' })).status, 400);
  assert.equal((await o.post(g, { title: 'A', console: 'nes', copies: 0 })).status, 400);
  assert.equal((await o.post(g, { title: 'A', console: 'nes', copies: 21 })).status, 400);
  assert.equal((await o.post(g, { title: 'A', console: 'nes', year: 1800 })).status, 400);
  assert.equal((await o.get('/api/libraries/abc')).status, 404);
  assert.equal((await o.get('/api/libraries/99999')).status, 404);
});

test('browse: search, console filter, sort', async () => {
  const o = await signedUp(app.base, 'browse');
  const lib = (await o.post('/api/libraries', { name: 'Browse' })).body.library;
  const g = `/api/libraries/${lib.id}/games`;
  await o.post(g, { title: 'Zelda Clone', console: 'snes', year: 1995 });
  await o.post(g, { title: 'Apple 100%', console: 'nes', year: 2001 });
  await o.post(g, { title: 'Mario Party', console: 'wii', year: 2010 });
  const titles = async (qs) => (await o.get(`${g}${qs}`)).body.games.map((x) => x.title);
  assert.deepEqual(await titles(''), ['Apple 100%', 'Mario Party', 'Zelda Clone']);
  assert.deepEqual(await titles('?search=ZELDA'), ['Zelda Clone']);
  assert.deepEqual(await titles('?search=100%25'), ['Apple 100%']);   // % is searched for, not a wildcard
  assert.deepEqual(await titles('?search=%25'), ['Apple 100%']);
  assert.deepEqual(await titles('?console=wii'), ['Mario Party']);
  assert.deepEqual(await titles('?sort=year'), ['Mario Party', 'Apple 100%', 'Zelda Clone']);
  assert.deepEqual(await titles('?sort=console'), ['Apple 100%', 'Zelda Clone', 'Mario Party']);
});

test('edit and delete games; cover upload is checked and served', async () => {
  const o = await signedUp(app.base, 'covers');
  const { lib, game } = await libraryWithGame(o, { title: 'Cover Me' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const form = new FormData();
  form.set('title', 'Covered');
  form.set('cover', new Blob([png], { type: 'image/png' }), 'c.png');
  const r = await o.req('PATCH', `/api/games/${game.id}`, form);
  assert.equal(r.status, 200);
  assert.equal(r.body.game.title, 'Covered');
  assert.match(r.body.game.cover, /^\/covers\/[a-f0-9]{32}\.png$/);
  const img = await o.req('GET', r.body.game.cover, undefined, { raw: true });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  // Not an image: refused.
  const bad = new FormData();
  bad.set('cover', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'x.html');
  assert.equal((await o.req('PATCH', `/api/games/${game.id}`, bad)).status, 400);
  const fake = new FormData();
  fake.set('cover', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.png');   // says PNG, is not
  assert.equal((await o.req('PATCH', `/api/games/${game.id}`, fake)).status, 400);
  assert.equal((await o.get(`/covers/..%2F..%2Fetc%2Fpasswd`)).status, 404);
  // Remove the cover, then delete the game.
  assert.equal((await o.patch(`/api/games/${game.id}`, { removeCover: true })).body.game.cover, null);
  assert.equal((await o.patch(`/api/games/${game.id}`, { year: 2005, region: 'PAL', notes: 'n' })).body.game.year, 2005);
  assert.equal((await o.patch(`/api/games/${game.id}`, { year: '' })).body.game.year, null);
  assert.equal((await o.del(`/api/games/${game.id}`)).status, 200);
  assert.equal((await o.get(`/api/games/${game.id}`)).status, 404);
  assert.equal((await o.get(`/api/libraries/${lib.id}/games`)).body.games.length, 0);
});

test('owner dashboard: members, pending invites, most played, who is playing', async () => {
  const o = await signedUp(app.base, 'dash');
  const m = await signedUp(app.base, 'dashm');
  const waiting = await signedUp(app.base, 'dashw');
  const { lib, game } = await libraryWithGame(o);
  await shareWith(o, m, lib);
  await o.post(`/api/libraries/${lib.id}/invites`, { username: waiting.username });
  const dev = (await m.post('/api/devices', { name: 'Laptop', platform: 'mac' })).body.device;
  assert.equal((await m.post(`/api/games/${game.id}/play`, { deviceId: dev.id })).status, 201);
  const s = (await o.get(`/api/libraries/${lib.id}/stats`)).body;
  assert.equal(s.members, 2);
  assert.equal(s.pending_invites, 1);
  assert.equal(s.pendingInvites.length, 1);
  assert.equal(s.games, 1);
  assert.equal(s.playingNow[0].username, m.username);
  assert.equal(s.loansOut[0].username, m.username);
  assert.equal(s.mostPlayed[0].title, 'Test Game');
});

test('deleting a library removes its games; only the owner can', async () => {
  const o = await signedUp(app.base, 'del');
  const { lib, game } = await libraryWithGame(o);
  assert.equal((await o.del(`/api/libraries/${lib.id}`, {})).status, 400);
  assert.equal((await o.del(`/api/libraries/${lib.id}`, { confirm: 'delete' })).status, 200);
  assert.equal((await o.get(`/api/games/${game.id}`)).status, 404);
});
