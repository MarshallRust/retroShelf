import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, signedUp, shareWith, pool } from './helpers.js';
import { crc32 } from '../src/zip.js';
import { loadSettings, runApp, launchCommand, findEmulators } from '../../host-agent/retroshelf-host.mjs';

let app;
const running = [];
before(async () => { app = await startApp(); });
after(async () => { for (const a of running) await a.stop(); await sleep(300); await app.close(); await pool.end(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await sleep(150);
  }
}
const quiet = () => {};
const EXT = process.platform === 'darwin' ? '.dylib' : process.platform === 'win32' ? '.dll' : '.so';

async function kit(client, body, deviceId) {
  const url = deviceId ? `/api/devices/${deviceId}/kit` : '/api/devices/kit';
  const res = await client.req('POST', url, body, { raw: true });
  return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
}

function unzip(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-app-'));
  fs.writeFileSync(path.join(dir, 'kit.zip'), buf);
  execFileSync('unzip', ['-q', path.join(dir, 'kit.zip'), '-d', dir]);
  return path.join(dir, 'RetroShelf');
}

/** A pretend emulator: writes the arguments it got to a file, waits a moment, exits. */
function fakeEmulators() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-emu-'));
  const log = path.join(dir, 'ran.json');
  const exe = path.join(dir, 'retroarch');
  fs.writeFileSync(exe, `#!${process.execPath}\nrequire('fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));\nsetTimeout(() => {}, 1200);\n`, { mode: 0o755 });
  const cores = path.join(dir, 'cores');
  fs.mkdirSync(cores);
  for (const c of ['mesen_libretro', 'snes9x_libretro', 'mgba_libretro']) fs.writeFileSync(path.join(cores, c + EXT), 'core');
  return { overrides: { only: true, retroarch: exe, cores }, log };
}

async function startComputer(client, name, overrides) {
  const k = await kit(client, { name, os: 'mac' });
  assert.equal(k.status, 200);
  const base = unzip(k.buf);
  const s = loadSettings([], {}, base);
  const a = runApp({ server: s.server, token: s.token, base: s.base, overrides, pollMs: 150, rescanMs: 500, settleMs: 0, log: quiet });
  running.push(a);
  await a.ready;
  return { base, deviceId: Number(k.headers.get('x-device-id')), settings: s, app: a };
}

test('crc32 matches the zip standard', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('app kit: has the program, its key and its folders; Download again switches the old key off', async () => {
  const me = await signedUp(app.base, 'kitme');
  assert.equal((await kit(me, { name: 'MacBook', os: 'linux' })).status, 400);
  assert.equal((await kit(me, { name: '', os: 'mac' })).status, 400);
  const mac = await kit(me, { name: 'MacBook', os: 'mac' });
  assert.equal(mac.status, 200);
  assert.match(mac.headers.get('content-disposition'), /RetroShelf \(Mac\)\.zip/);
  const dir = unzip(mac.buf);
  for (const f of ['Start RetroShelf.command', 'README.txt', 'retroshelf.mjs', 'retroshelf.json', 'Downloaded', 'Emulators', 'My shelf/Which folder is which.txt']) {
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  for (const slug of ['wii', 'ngc', 'nes', 'snes', 'gb', 'gbc', 'gba']) assert.ok(fs.statSync(path.join(dir, 'My shelf', slug)).isDirectory(), slug);
  assert.ok(fs.statSync(path.join(dir, 'Start RetroShelf.command')).mode & 0o100, 'Mac start file is executable');
  const s = loadSettings([], {}, dir);
  assert.equal(s.server, app.base);
  assert.equal(s.deviceName, 'MacBook');
  assert.match(s.token, /^rsd_/);
  assert.ok(s.device > 0);

  const devices = (await me.get('/api/devices')).body.devices;
  assert.equal(devices.length, 1);
  assert.equal(devices[0].hasApp, true);
  assert.equal(devices[0].app.online, false);

  const win = await kit(me, { os: 'windows' }, s.device);
  assert.equal(win.status, 200);
  const wdir = unzip(win.buf);
  const bat = fs.readFileSync(path.join(wdir, 'Start RetroShelf.bat'), 'utf8');
  assert.ok(bat.includes('\r\n') && !/[^\r]\n/.test(bat), 'the .bat uses Windows line endings');
  assert.ok(fs.existsSync(path.join(wdir, 'get-node.ps1')));
  const ws = loadSettings([], {}, wdir);
  assert.equal(ws.device, s.device);
  const hello = (token) => fetch(`${app.base}/api/launcher/hello`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal((await hello(s.token)).status, 401);
  assert.equal((await hello(ws.token)).status, 200);
  const other = await signedUp(app.base, 'kitother');
  assert.equal((await kit(other, { os: 'mac' }, s.device)).status, 404);
});

test('emulator choice: Dolphin for Wii, RetroArch plus the right core for the rest, and what is missing', () => {
  const none = { dolphin: null, retroarch: null, cores: {} };
  assert.match(launchCommand(none, 'wii', '/g.iso').missing, /Install Dolphin/);
  assert.match(launchCommand({ ...none, retroarch: '/ra' }, 'snes', '/g.sfc').missing, /Snes9x core/);
  assert.deepEqual(launchCommand({ dolphin: '/d', retroarch: null, cores: {} }, 'ngc', '/g.rvz'), { name: 'Dolphin', cmd: '/d', args: ['-b', '-e', '/g.rvz'] });
  assert.deepEqual(launchCommand({ dolphin: null, retroarch: '/ra', cores: { mgba_libretro: '/c/mgba' } }, 'gbc', '/g.gbc').args, ['-L', '/c/mgba', '/g.gbc']);
  const found = findEmulators({ overrides: { only: true } });
  assert.equal(found.dolphin, null);
});

test('Play: the hosting computer shares My shelf, the player computer downloads and opens the game, then reports done', async () => {
  const owner = await signedUp(app.base, 'appowner');
  const member = await signedUp(app.base, 'appmember');
  const lib = (await owner.post('/api/libraries', { name: 'App Shelf' })).body.library;
  await shareWith(owner, member, lib);

  const emu = fakeEmulators();
  const host = await startComputer(owner, 'Host PC', emu.overrides);
  const game = crypto.randomBytes(300 * 1024);
  fs.writeFileSync(path.join(host.base, 'My shelf', 'nes', 'App Game (USA).nes'), game);

  // Not hosted until the owner picks this computer on Manage.
  assert.equal((await owner.get(`/api/libraries/${lib.id}`)).body.library.host, null);
  assert.equal((await owner.patch(`/api/libraries/${lib.id}`, { hostDeviceId: host.deviceId })).status, 200);
  const g = await until(async () => (await member.get(`/api/libraries/${lib.id}/games`)).body.games.find((x) => x.title === 'App Game'));
  await until(async () => (await member.get(`/api/libraries/${lib.id}`)).body.library.host?.online);
  const ownerView = (await owner.get(`/api/libraries/${lib.id}`)).body.library.host;
  assert.equal(ownerView.computer, 'Host PC');
  assert.equal(ownerView.deviceId, host.deviceId);

  // The member's own computer, with the app running.
  const mine = await startComputer(member, 'Member Mac', emu.overrides);
  const dev = await until(async () => (await member.get('/api/devices')).body.devices.find((d) => d.app?.online));
  assert.equal(dev.app.emulators.retroarch, true);
  assert.equal(dev.app.emulators.cores.mesen_libretro, true);
  assert.equal(dev.app.emulators.dolphin, false);

  const play = await member.post(`/api/games/${g.id}/play`, { deviceId: mine.deviceId });
  assert.equal(play.status, 201);
  const reqId = play.body.request.id;
  const final = await until(async () => {
    const r = (await member.get('/api/launch-requests')).body.requests.find((x) => x.id === reqId);
    return ['done', 'failed'].includes(r.status) && r;
  });
  assert.equal(final.status, 'done', final.message);
  const saved = path.join(mine.base, 'Downloaded', 'nes', 'App Game (USA).nes');
  assert.ok(fs.readFileSync(saved).equals(game), 'the game was downloaded into Downloaded/nes, byte for byte');
  const ran = JSON.parse(fs.readFileSync(emu.log, 'utf8'));
  assert.deepEqual(ran, ['-L', path.join(emu.overrides.cores, 'mesen_libretro' + EXT), saved]);
  const hist = (await member.get('/api/history')).body;
  assert.equal(hist.playingNow.length, 0);
  assert.ok(hist.totals.find((t) => t.gameId === g.id));
  assert.ok(fs.readdirSync(path.join(mine.base, 'Downloaded', 'nes')).every((f) => !f.endsWith('.part')));

  // The member gives the copy back, and the owner plays on the hosting computer itself: no download, straight from My shelf.
  const loan = (await member.get(`/api/games/${g.id}`)).body.game.myLoan;
  assert.equal((await member.post(`/api/loans/${loan.id}/return`)).status, 200);
  fs.rmSync(emu.log);
  const own = await owner.post(`/api/games/${g.id}/play`, { deviceId: host.deviceId });
  assert.equal(own.status, 201);
  await until(async () => (await owner.get('/api/launch-requests')).body.requests.find((x) => x.id === own.body.request.id).status === 'done');
  assert.equal(JSON.parse(fs.readFileSync(emu.log, 'utf8'))[2], path.join(host.base, 'My shelf', 'nes', 'App Game (USA).nes'));
  assert.ok(!fs.existsSync(path.join(host.base, 'Downloaded', 'nes', 'App Game (USA).nes')));

  // A Wii game with no Dolphin: the request fails with what to install, and no play time is counted.
  fs.writeFileSync(path.join(host.base, 'My shelf', 'wii', 'Wii Thing (USA).iso'), crypto.randomBytes(1000));
  const wii = await until(async () => (await member.get(`/api/libraries/${lib.id}/games`)).body.games.find((x) => x.title === 'Wii Thing'));
  const wp = await member.post(`/api/games/${wii.id}/play`, { deviceId: mine.deviceId });
  const failed = await until(async () => {
    const r = (await member.get('/api/launch-requests')).body.requests.find((x) => x.id === wp.body.request.id);
    return r.status === 'failed' && r;
  });
  assert.match(failed.message, /Install Dolphin/);
  const { rows: [ps] } = await pool.query('SELECT seconds, ended_at FROM play_sessions WHERE launch_request_id = $1', [wp.body.request.id]);
  assert.equal(ps.seconds, 0);
  assert.ok(ps.ended_at);
});

test('Host from: only your app computers, one shelf per computer, and nobody else can take it over', async () => {
  const owner = await signedUp(app.base, 'hostrules');
  const a = (await owner.post('/api/libraries', { name: 'Shelf A' })).body.library;
  const b = (await owner.post('/api/libraries', { name: 'Shelf B' })).body.library;
  const { body: { device: plain, token: plainToken } } = await owner.post('/api/devices', { name: 'Old style', platform: 'mac' });
  assert.equal((await owner.patch(`/api/libraries/${a.id}`, { hostDeviceId: plain.id })).status, 400);
  const k = await kit(owner, { name: 'Desk', os: 'windows' });
  const deskId = Number(k.headers.get('x-device-id'));
  assert.equal((await owner.patch(`/api/libraries/${a.id}`, { hostDeviceId: deskId })).status, 200);
  const clash = await owner.patch(`/api/libraries/${b.id}`, { hostDeviceId: deskId });
  assert.equal(clash.status, 409);
  assert.match(clash.body.error, /already hosts "Shelf A"/);
  const stranger = await signedUp(app.base, 'hoststranger');
  assert.equal((await stranger.patch(`/api/libraries/${a.id}`, { hostDeviceId: deskId })).status, 404);
  // The older host program with another token can't steal a shelf hosted by the app.
  const sync = await fetch(`${app.base}/api/host/sync`, {
    method: 'POST', headers: { Authorization: `Bearer ${plainToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ shelf: a.id, games: [] }),
  });
  assert.equal(sync.status, 409);
  // Stop hosting.
  assert.equal((await owner.patch(`/api/libraries/${a.id}`, { hostDeviceId: null })).status, 200);
  assert.equal((await owner.patch(`/api/libraries/${b.id}`, { hostDeviceId: deskId })).status, 200);
});

test('Host from Manage: the app downloaded for a shelf hosts it right away and keeps watching My shelf', async () => {
  const owner = await signedUp(app.base, 'onestep');
  const stranger = await signedUp(app.base, 'onestepx');
  const lib = (await owner.post('/api/libraries', { name: 'One Step' })).body.library;
  const theirs = (await stranger.post('/api/libraries', { name: 'Not yours' })).body.library;
  assert.equal((await kit(owner, { name: 'Desk', os: 'mac', hostShelf: theirs.id })).status, 404);
  const k = await kit(owner, { name: 'Desk', os: 'mac', hostShelf: lib.id });
  assert.equal(k.status, 200);
  const deviceId = Number(k.headers.get('x-device-id'));
  const shelf = (await owner.get(`/api/libraries/${lib.id}`)).body.library;
  assert.equal(shelf.host.deviceId, deviceId);
  assert.equal(shelf.host.online, false);
  const base = unzip(k.buf);
  const s = loadSettings([], {}, base);
  const a = runApp({ server: s.server, token: s.token, base: s.base, overrides: { only: true }, pollMs: 150, rescanMs: 600000, settleMs: 300, log: quiet });
  running.push(a);
  await a.ready;
  await until(async () => (await owner.get(`/api/libraries/${lib.id}`)).body.library.host?.online);
  fs.writeFileSync(path.join(base, 'My shelf', 'snes', 'Quick Add (USA).sfc'), crypto.randomBytes(4000));
  await until(async () => (await owner.get(`/api/libraries/${lib.id}/games`)).body.games.some((g) => g.title === 'Quick Add'), 10000);
});
