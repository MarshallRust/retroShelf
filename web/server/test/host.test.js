import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, signedUp, shareWith, pool } from './helpers.js';
import { runAgent, safePath, scan, describe } from '../../host-agent/retroshelf-host.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.close(); await pool.end(); });

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const quiet = () => {};

async function hostedShelf() {
  const owner = await signedUp(app.base, 'host');
  const member = await signedUp(app.base, 'guest');
  const stranger = await signedUp(app.base, 'stranger');
  const lib = (await owner.post('/api/libraries', { name: 'Hosted' })).body.library;
  await shareWith(owner, member, lib);
  const { token } = (await owner.post('/api/devices', { name: 'Host PC', platform: 'mac' })).body;

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-games-'));
  fs.mkdirSync(path.join(folder, 'wii'));
  fs.mkdirSync(path.join(folder, 'nes'));
  const big = crypto.randomBytes(3.5 * 1024 * 1024);         // four chunks at 1 MB
  const small = crypto.randomBytes(1000);
  fs.writeFileSync(path.join(folder, 'wii', 'Big Game, The (USA).iso'), big);
  fs.writeFileSync(path.join(folder, 'nes', 'Small Game (USA).nes'), small);
  fs.writeFileSync(path.join(folder, 'nes', 'nes_bios.bin'), 'never listed');
  // A game the owner added by hand earlier: the file should attach to it, not make a duplicate.
  await owner.post(`/api/libraries/${lib.id}/games`, { title: 'Small Game', console: 'nes', copies: 2 });
  return { owner, member, stranger, lib, token, folder, big, small };
}

test('title and region come from the file name; folder scan skips BIOS and junk', () => {
  assert.deepEqual(describe('Legend of Zelda, The - Twilight Princess (USA) (En,Fr,Es) (Rev 2).nkit 2.iso'),
    { title: 'The Legend of Zelda: Twilight Princess', region: 'NTSC-U' });
  assert.deepEqual(describe('Dr. Mario (Japan, USA) (Rev 1).nes'), { title: 'Dr. Mario', region: 'NTSC-U' });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-scan-'));
  fs.mkdirSync(path.join(folder, 'gba'));
  fs.writeFileSync(path.join(folder, 'gba', 'A.gba'), 'x');
  fs.writeFileSync(path.join(folder, 'gba', 'gba_bios.bin'), 'x');
  fs.writeFileSync(path.join(folder, 'gba', 'notes.txt'), 'x');
  fs.writeFileSync(path.join(folder, 'loose-file.iso'), 'x');
  assert.deepEqual(scan(folder).map((g) => g.fileName), ['A.gba']);
});

test('the agent only reads inside its folder', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-safe-'));
  fs.mkdirSync(path.join(folder, 'wii'));
  fs.writeFileSync(path.join(folder, 'wii', 'ok.iso'), 'x');
  const outside = path.join(os.tmpdir(), `rs-secret-${Date.now()}.txt`);
  fs.writeFileSync(outside, 'secret');
  fs.symlinkSync(outside, path.join(folder, 'wii', 'link.iso'));
  assert.ok(safePath(folder, 'wii', 'ok.iso'));
  assert.equal(safePath(folder, 'wii', '../../etc/passwd'), null);
  assert.equal(safePath(folder, '..', 'ok.iso'), null);
  assert.equal(safePath(folder, 'wii', '.hidden'), null);
  assert.equal(safePath(folder, 'wii', 'link.iso'), null);          // a symlink that leaves the folder
  assert.equal(safePath(folder, 'wii', 'missing.iso'), null);
});

test('host program: sync, online, member downloads the exact bytes, then offline', async () => {
  const { owner, member, stranger, lib, token, folder, big, small } = await hostedShelf();
  const before = (await owner.get(`/api/libraries/${lib.id}`)).body.library;
  assert.equal(before.host, null);                                  // never hosted yet

  const agent = runAgent({ settleMs: 0, server: app.base, token, shelf: lib.id, folder, chunkBytes: 1024 * 1024, log: quiet });
  await agent.ready;

  const shelf = (await member.get(`/api/libraries/${lib.id}`)).body.library;
  assert.equal(shelf.host.online, true);
  assert.equal(shelf.host.computer, undefined);                     // only the owner sees the computer's name
  assert.equal((await owner.get(`/api/libraries/${lib.id}`)).body.library.host.computer, 'Host PC');

  const games = (await member.get(`/api/libraries/${lib.id}/games`)).body.games;
  assert.equal(games.length, 2);                                    // Small Game was attached, BIOS was not listed
  const bigGame = games.find((g) => g.title === 'The Big Game');
  const smallGame = games.find((g) => g.title === 'Small Game');
  assert.equal(smallGame.copies, 2);
  assert.equal(smallGame.file.size, 1000);
  assert.equal(bigGame.hostOnline, true);
  assert.equal(bigGame.region, 'NTSC-U');

  // Rules: strangers get 404, members need a copy, owners do not.
  assert.equal((await stranger.get(`/api/games/${bigGame.id}/download-check`)).status, 404);
  assert.equal((await member.get(`/api/games/${bigGame.id}/download-check`)).status, 403);
  assert.equal((await member.get(`/api/games/${bigGame.id}/download`)).status, 403);
  assert.equal((await member.post(`/api/games/${bigGame.id}/checkout`)).status, 201);
  const check = await member.get(`/api/games/${bigGame.id}/download-check`);
  assert.equal(check.status, 200);
  assert.equal(check.body.size, big.length);

  // The download: same bytes, right size, a file name.
  const res = await member.req('GET', `/api/games/${bigGame.id}/download`, undefined, { raw: true });
  assert.equal(res.status, 200);
  assert.equal(Number(res.headers.get('content-length')), big.length);
  assert.match(res.headers.get('content-disposition'), /attachment; filename="Big Game, The \(USA\)\.iso"/);
  assert.equal(sha(Buffer.from(await res.arrayBuffer())), sha(big));

  const ownerRes = await owner.req('GET', `/api/games/${smallGame.id}/download`, undefined, { raw: true });
  assert.equal(sha(Buffer.from(await ownerRes.arrayBuffer())), sha(small));   // the owner needs no checkout

  // Stop the program: the shelf goes offline right away and downloads say why.
  await agent.stop();
  assert.equal((await member.get(`/api/libraries/${lib.id}`)).body.library.host.online, false);
  const off = await member.get(`/api/games/${bigGame.id}/download-check`);
  assert.equal(off.status, 409);
  assert.match(off.body.error, /offline/);
});

test('host program: wrong account or token cannot touch the shelf', async () => {
  const { owner, stranger, lib, token } = await hostedShelf();
  const other = (await stranger.post('/api/devices', { name: 'Other PC', platform: 'windows' })).body.token;
  const call = (t, p, body) => fetch(app.base + p, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await call(other, '/api/host/sync', { shelf: lib.id, games: [] })).status, 404);   // not their shelf
  assert.equal((await call('rsd_nope', '/api/host/sync', { shelf: lib.id, games: [] })).status, 401);
  assert.equal((await call(token, '/api/host/sync', { shelf: lib.id, games: 'x' })).status, 400);
  // Hostile file names are skipped, not stored.
  const r = await call(token, '/api/host/sync', { shelf: lib.id, games: [
    { console: 'wii', fileName: '../../etc/passwd', size: 5, title: 'x' },
    { console: 'wii', fileName: 'a/b.iso', size: 5, title: 'x' },
    { console: 'nope', fileName: 'b.iso', size: 5, title: 'x' },
    { console: 'wii', fileName: 'fine.iso', size: 5, title: 'Fine' },
  ] });
  assert.deepEqual((await r.json()).skipped, 3);
  assert.equal((await owner.get(`/api/libraries/${lib.id}/games`)).body.games.length, 2);   // the hand-made Small Game plus Fine
  // The page cannot be reached with a device token as a cookie substitute.
  assert.equal((await fetch(app.base + '/api/libraries', { headers: { authorization: `Bearer ${token}` } })).status, 401);
});

test('a file that vanished from the host is marked missing and the member is told', async () => {
  const { owner, member, lib, token, folder } = await hostedShelf();
  const agent = runAgent({ settleMs: 0, server: app.base, token, shelf: lib.id, folder, chunkBytes: 1024 * 1024, log: quiet });
  await agent.ready;
  const g = (await member.get(`/api/libraries/${lib.id}/games`)).body.games.find((x) => x.title === 'The Big Game');
  await member.post(`/api/games/${g.id}/checkout`);
  fs.unlinkSync(path.join(folder, 'wii', 'Big Game, The (USA).iso'));                 // deleted after the last scan
  const res = await member.get(`/api/games/${g.id}/download`);
  assert.equal(res.status, 502);
  assert.match(res.body.error, /could not send/);
  // The next scan marks it missing, and it is not deleted.
  await fetch(app.base + '/api/host/sync', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ shelf: lib.id, games: scan(folder) }) });
  const after = (await member.get(`/api/games/${g.id}`)).body.game;
  assert.equal(after.file.missing, true);
  assert.equal((await member.get(`/api/games/${g.id}/download-check`)).status, 409);
  await agent.stop();
});

test('a host program that cannot reach the server at start reports it instead of crashing', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-down-'));
  const agent = runAgent({ settleMs: 0, server: 'http://127.0.0.1:9', token: 'rsd_nothing', shelf: 1, folder, log: quiet });
  await assert.rejects(agent.ready);
  const result = await agent.finished;          // resolves (with the error), never rejects
  assert.ok(result instanceof Error);
});

test('a game dropped into the folder shows up in seconds, but not while it is still being copied', async () => {
  const owner = await signedUp(app.base, 'dropper');
  const lib = (await owner.post('/api/libraries', { name: 'Drop Shelf' })).body.library;
  const { token } = (await owner.post('/api/devices', { name: 'Drop PC', platform: 'mac' })).body;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-drop-'));
  fs.mkdirSync(path.join(folder, 'gba'));
  // A long rescan on purpose: only the folder watcher can make this fast.
  const agent = runAgent({ server: app.base, token, shelf: lib.id, folder, rescanMs: 600000, settleMs: 1500, log: quiet });
  await agent.ready;
  const titles = async () => (await owner.get(`/api/libraries/${lib.id}/games`)).body.games.map((g) => g.title);
  const started = Date.now();
  fs.writeFileSync(path.join(folder, 'gba', 'Dropped In (USA).gba'), crypto.randomBytes(5000));
  await new Promise((r) => setTimeout(r, 900));
  assert.deepEqual(await titles(), [], 'a file that just changed is not shared yet');
  for (;;) {
    if ((await titles()).includes('Dropped In')) break;
    assert.ok(Date.now() - started < 10000, 'the game showed up within 10 seconds');
    await new Promise((r) => setTimeout(r, 200));
  }
  await agent.stop();
});
