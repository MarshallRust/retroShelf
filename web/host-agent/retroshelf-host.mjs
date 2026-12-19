#!/usr/bin/env node
// RetroShelf for one of your computers. Two jobs:
//  - Play: when you press Play on the website and pick this computer, it downloads the game (if it
//    is not here yet) and opens it in Dolphin or RetroArch, then reports when you close it.
//  - Host: if this computer hosts one of your shelves (picked on the shelf's Manage page), it shares
//    the games in its "My shelf" folder. Your games stay here. It only ever reads that folder.
//
// The app kit from the Devices page runs it with no arguments: settings come from retroshelf.json.
// The older single-shelf way still works:
//   node retroshelf-host.mjs --server https://your-link --token rsd_... --shelf 3 --folder ~/Games
//
// Folder layout: <folder>/<console>/<game file>, with console names like wii, ngc, nes, snes,
// gb, gbc, gba, wiiu, ps2, psx, psp (the same layout as library/roms). Needs Node 18 or newer.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const VERSION = '2.0';

const SKIP = /bios|\.(sav|srm|state|ini|txt|json|part|tmp|db)$/i;
const POLL_TIMEOUT_MS = 45000;
const RESCAN_MS = 60 * 1000;   // a safety net: the folder is also watched, so new games usually show up in seconds
const SETTLE_MS = 4000;        // a file must be unchanged this long before it is shared (it may still be copying)
const MAX_JOBS = 3;

/** "Legend of Zelda, The - Twilight Princess (USA) (Rev 2).nkit 2.iso" -> title and region. */
export function describe(file) {
  let name = file.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/\.nkit( \d+)?$/i, '');
  const tags = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
  const region = tags.some((t) => /usa/i.test(t)) ? 'NTSC-U'
    : tags.some((t) => /japan/i.test(t)) ? 'NTSC-J'
    : tags.some((t) => /europe|australia/i.test(t)) ? 'PAL' : null;
  name = name.replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '').trim();
  name = name.replace(/^(.*?), (The|A|An)( - |$)/i, (m, rest, art, sep) => `${art} ${rest}${sep}`);
  name = name.replace(/ - /g, ': ').replace(/\s+/g, ' ').trim();
  return { title: name, region };
}

/** Every game file under <folder>/<console>/. Never follows a path outside the folder. */
export function scan(folder) {
  const found = [];
  for (const slug of fs.readdirSync(folder)) {
    const dir = path.join(folder, slug);
    let st;
    try { st = fs.statSync(dir); } catch { continue; }
    if (slug.startsWith('.') || !st.isDirectory() || !/^[a-z0-9]+$/.test(slug)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (file.startsWith('.') || SKIP.test(file)) continue;
      let f;
      try { f = fs.statSync(path.join(dir, file)); } catch { continue; }
      if (!f.isFile()) continue;
      found.push({ console: slug, fileName: file, size: f.size, modified: f.mtimeMs, ...describe(file) });
    }
  }
  return found;
}

/** The path of a file the server asked for, or null if it is not inside the folder. */
export function safePath(folder, consoleSlug, fileName) {
  if (!/^[a-z0-9]+$/.test(consoleSlug || '') || typeof fileName !== 'string' || !fileName || /[\\/\0]/.test(fileName) || fileName.startsWith('.')) return null;
  const root = fs.realpathSync(folder);
  let real;
  try { real = fs.realpathSync(path.join(root, consoleSlug, fileName)); } catch { return null; }
  return real.startsWith(root + path.sep) ? real : null;
}

const sleep = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });

function putChunk(url, token, headers, stream, length) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'Content-Length': length, ...headers },
    }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    stream.on('error', (e) => req.destroy(e));
    stream.pipe(req);
  });
}

export function runAgent({ server, token, shelf, folder, chunkBytes = 32 * 1024 * 1024, rescanMs = RESCAN_MS, settleMs = SETTLE_MS, log = console.log }) {
  const base = server.replace(/\/+$/, '');
  const ctl = new AbortController();
  const auth = { Authorization: `Bearer ${token}` };
  let jobs = 0;
  let first = true;
  let fatal = null;
  let loopDone;
  let stopped = false;

  const api = async (method, p, body, signal) => {
    const res = await fetch(base + p, {
      method, signal, headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (res.status === 401) throw Object.assign(new Error(`${json?.error || 'The token was refused.'} If you downloaded a newer host kit, use that one. Otherwise download a new kit from your shelf's Manage page.`), { fatal: true });
    if (res.status === 404 && p.startsWith('/api/host/sync')) throw Object.assign(new Error(json?.error || 'No such shelf.'), { fatal: true });
    return { status: res.status, json };
  };

  // A file still being copied in keeps changing; leave it out until it has sat still for SETTLE_MS.
  let syncing = null;
  let again = false;
  let settleTimer = null;
  async function sync() {
    if (syncing) { again = true; return syncing; }
    syncing = (async () => {
      try { await syncOnce(); } finally { syncing = null; }
      if (again) { again = false; await sync(); }
    })();
    return syncing;
  }
  async function syncOnce() {
    const now = Date.now();
    const all = scan(folder);
    const settling = all.filter((g) => now - g.modified < settleMs);
    const games = all.filter((g) => now - g.modified >= settleMs).map(({ modified, ...g }) => g);
    if (settling.length && !settleTimer) {
      settleTimer = setTimeout(() => { settleTimer = null; sync().catch((e) => log(`Rescan failed: ${e.message}`)); }, settleMs + 200);
    }
    const { status, json } = await api('POST', '/api/host/sync', { shelf: Number(shelf), games });
    if (status !== 200) throw new Error(json?.error || `Sync failed (${status}).`);
    const changed = json.added || json.attached || json.missing || json.skipped || first;
    first = false;
    if (!changed) return;
    log(`Your shelf is online with ${games.length} game ${games.length === 1 ? 'file' : 'files'}: ${json.added} new, ${json.attached} matched to games already on the shelf, ${json.updated} already known, ${json.missing} gone${json.skipped ? `, ${json.skipped} skipped` : ''}.`);
    if (!games.length && !settling.length) log('Put games in the console folders inside your games folder (wii, ngc, nes, snes, gb, gbc, gba). They show up a few seconds after they finish copying.');
  }

  async function send(job) {
    const fileFail = (why) => api('POST', `/api/host/transfers/${job.transferId}/fail`, { reason: why }).catch(() => {});
    const file = safePath(folder, job.console, job.fileName);
    if (!file) { log(`Refused a request for "${job.fileName}": not a game file in your folder.`); return fileFail('not in the shared folder'); }
    const size = fs.statSync(file).size;
    if (size !== job.size) { log(`"${job.fileName}" changed size. Telling the server.`); return fileFail('the file changed'); }
    log(`Sending ${job.fileName} (${(size / 1048576).toFixed(0)} MB)...`);
    let n = 0;
    for (let start = 0; start < size; start += chunkBytes, n++) {
      const end = Math.min(start + chunkBytes, size) - 1;
      const r = await putChunk(`${base}/api/host/transfers/${job.transferId}/chunk/${n}`, token, {}, fs.createReadStream(file, { start, end }), end - start + 1);
      if (r.status !== 200) { log(`The server stopped the download (${r.status}). The person may have cancelled.`); return; }
    }
    const done = await api('POST', `/api/host/transfers/${job.transferId}/done`);
    // 404 here just means the download had already completed and closed on the server's side.
    log(done.status === 200 || done.status === 404 ? `Sent ${job.fileName}.` : `Finished sending, but the server said: ${done.json?.error || done.status}`);
  }

  async function loop() {
    let wait = 2000;
    while (!stopped) {
      try {
        if (jobs >= MAX_JOBS) { await sleep(500, ctl.signal); continue; }
        // Node 18 has no AbortSignal.any, so combine the timeout and the stop signal by hand.
        const pc = new AbortController();
        const timer = setTimeout(() => pc.abort(), POLL_TIMEOUT_MS);
        const onStop = () => pc.abort();
        ctl.signal.addEventListener('abort', onStop, { once: true });
        let polled;
        try { polled = await api('GET', `/api/host/poll?shelf=${Number(shelf)}`, null, pc.signal); }
        finally { clearTimeout(timer); ctl.signal.removeEventListener('abort', onStop); }
        const { status, json } = polled;
        wait = 2000;
        if (status === 200 && json?.job) {
          jobs++;
          send(json.job).catch((e) => log(`Download failed: ${e.message}`)).finally(() => { jobs--; });
        } else if (status !== 204 && status !== 200) await sleep(5000, ctl.signal);
      } catch (e) {
        if (stopped || ctl.signal.aborted) break;
        if (e.fatal) { log(`Stopping: ${e.message}`); stopped = true; fatal = e; ctl.abort(); break; }
        if (e.name === 'AbortError' || e.name === 'TimeoutError') continue;
        log(`Cannot reach the server (${e.cause?.code || e.message}). Trying again in ${wait / 1000}s.`);
        await sleep(wait, ctl.signal);
        wait = Math.min(wait * 2, 30000);
      }
    }
  }

  const ready = (async () => {
    await sync();
    const rescan = setInterval(() => sync().catch((e) => {
      if (e.fatal && !stopped) { log(`Stopping: ${e.message}`); stopped = true; fatal = e; ctl.abort(); return; }
      log(`Rescan failed: ${e.message}`);
    }), rescanMs);
    // Watch the folder too, so a game dropped in shows up in seconds instead of at the next rescan.
    let watcher = null;
    let soon = null;
    try {
      watcher = fs.watch(folder, { recursive: true }, () => {
        clearTimeout(soon);
        soon = setTimeout(() => sync().catch((e) => log(`Rescan failed: ${e.message}`)), 1500);
      });
      watcher.on('error', () => {});
    } catch { /* no folder watching here: the rescan timer still covers it */ }
    ctl.signal.addEventListener('abort', () => { clearInterval(rescan); clearTimeout(soon); clearTimeout(settleTimer); watcher?.close(); }, { once: true });
    loopDone = loop();
  })();

  return {
    ready,
    /** Settles when the agent stops by itself (for example, its token was switched off). Resolves to the error, or null. */
    // Never rejects: a failed start resolves to its error, so nobody is left with an unhandled rejection (which ends Node).
    finished: ready.then(() => loopDone).then(() => fatal, (e) => e),
    async stop() {
      stopped = true; ctl.abort();
      await api('POST', '/api/host/offline', { shelf: Number(shelf) }).catch(() => {});
    },
  };
}

// ---------------------------------------------------------------- play: emulators
export const EMULATOR_FOR = { wii: 'dolphin', ngc: 'dolphin', nes: 'retroarch', snes: 'retroarch', gb: 'retroarch', gbc: 'retroarch', gba: 'retroarch' };
export const CORE_FOR = { nes: 'mesen_libretro', snes: 'snes9x_libretro', gb: 'mgba_libretro', gbc: 'mgba_libretro', gba: 'mgba_libretro' };
const EMULATOR_NAME = { dolphin: 'Dolphin', retroarch: 'RetroArch' };
const CORE_NAME = { mesen_libretro: 'Mesen', snes9x_libretro: 'Snes9x', mgba_libretro: 'mGBA' };

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** Looks for an executable by name up to two folders deep (for emulators unzipped into Emulators/). */
function findIn(dir, names, depth = 2) {
  if (!isDir(dir)) return null;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && names.includes(e.name.toLowerCase())) return path.join(dir, e.name);
  if (depth > 0) for (const e of entries) if (e.isDirectory() && !e.name.endsWith('.app')) { const f = findIn(path.join(dir, e.name), names, depth - 1); if (f) return f; }
  return null;
}

function onPath(name, env) {
  for (const d of (env.PATH || '').split(path.delimiter)) if (d && isFile(path.join(d, name))) return path.join(d, name);
  return null;
}

/**
 * Where Dolphin, RetroArch and its cores are on this computer. `overrides` (from retroshelf.json,
 * "emulators": { "dolphin": path, "retroarch": path, "cores": folder }) wins over the usual places.
 */
export function findEmulators({ base, overrides = {}, platform = process.platform, home = os.homedir(), env = process.env } = {}) {
  const emu = base ? path.join(base, 'Emulators') : null;
  const first = (list) => list.find((p) => p && isFile(p)) || null;
  if (overrides.only) {
    // Tests: look only where we are told, never at real emulators on this machine.
    const ext = platform === 'darwin' ? '.dylib' : platform === 'win32' ? '.dll' : '.so';
    const cores = {};
    for (const core of new Set(Object.values(CORE_FOR))) cores[core] = overrides.cores && isFile(path.join(overrides.cores, core + ext)) ? path.join(overrides.cores, core + ext) : null;
    return { dolphin: first([overrides.dolphin]), retroarch: first([overrides.retroarch]), cores };
  }
  let dolphin; let retroarch; let coreDirs; let ext;
  if (platform === 'darwin') {
    const app = (name, bin) => [`/Applications/${name}.app/Contents/MacOS/${bin}`, path.join(home, `Applications/${name}.app/Contents/MacOS/${bin}`), emu && path.join(emu, `${name}.app/Contents/MacOS/${bin}`)];
    dolphin = first([overrides.dolphin, ...app('Dolphin', 'Dolphin')]);
    retroarch = first([overrides.retroarch, ...app('RetroArch', 'RetroArch')]);
    coreDirs = [overrides.cores, path.join(home, 'Library/Application Support/RetroArch/cores'), emu && path.join(emu, 'cores')];
    ext = '.dylib';
  } else if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    dolphin = first([overrides.dolphin, path.join(pf, 'Dolphin', 'Dolphin.exe'), path.join(pf, 'Dolphin-x64', 'Dolphin.exe'),
      path.join(local, 'Programs', 'Dolphin', 'Dolphin.exe')]) || findIn(emu, ['dolphin.exe']);
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    retroarch = first([overrides.retroarch, 'C:\\RetroArch-Win64\\retroarch.exe', path.join(pf, 'RetroArch', 'retroarch.exe'),
      path.join(pf86, 'Steam', 'steamapps', 'common', 'RetroArch', 'retroarch.exe'),
      path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'RetroArch', 'retroarch.exe')]) || findIn(emu, ['retroarch.exe']);
    coreDirs = [overrides.cores, retroarch && path.join(path.dirname(retroarch), 'cores'), emu && path.join(emu, 'cores')];
    ext = '.dll';
  } else {
    dolphin = first([overrides.dolphin, onPath('dolphin-emu', env)]);
    retroarch = first([overrides.retroarch, onPath('retroarch', env)]);
    coreDirs = [overrides.cores, path.join(home, '.config/retroarch/cores'), '/usr/lib/libretro', emu && path.join(emu, 'cores')];
    ext = '.so';
  }
  const cores = {};
  for (const core of new Set(Object.values(CORE_FOR))) {
    cores[core] = coreDirs.filter(Boolean).map((d) => path.join(d, core + ext)).find(isFile) || null;
  }
  return { dolphin, retroarch, cores };
}

/** The command that opens a game, or { missing: "what to install" }. */
export function launchCommand(found, consoleSlug, file) {
  const key = EMULATOR_FOR[consoleSlug];
  if (!key) return { missing: `RetroShelf can't open ${consoleSlug} games yet.` };
  if (!found[key]) return { missing: `Install ${EMULATOR_NAME[key]} on this computer, then press Play again. The Downloads page links it.` };
  if (key === 'dolphin') return { name: 'Dolphin', cmd: found.dolphin, args: ['-b', '-e', file] };
  const core = CORE_FOR[consoleSlug];
  if (!found.cores[core]) return { missing: `RetroArch needs its ${CORE_NAME[core]} core. In RetroArch: Main Menu, Online Updater, Core Downloader, then pick ${CORE_NAME[core]}.` };
  return { name: 'RetroArch', cmd: found.retroarch, args: ['-L', found.cores[core], file] };
}

const QUICK_EXIT_MS = 3000;

/** Opens the game and resolves when the emulator closes: { ok, seconds, message }. */
export function runEmulator(launch) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let child;
    try {
      child = spawn(launch.cmd, launch.args, { cwd: path.dirname(launch.cmd), stdio: 'ignore', windowsHide: false });
    } catch (e) {
      resolve({ ok: false, message: `${launch.name} would not start (${e.message}).` });
      return;
    }
    child.once('error', (e) => resolve({ ok: false, message: `${launch.name} would not start (${e.code || e.message}).` }));
    child.once('exit', (code) => {
      const ms = Date.now() - startedAt;
      if (code && ms < QUICK_EXIT_MS) resolve({ ok: false, message: `${launch.name} closed right away (code ${code}). Try opening the game in ${launch.name} by hand to see why.` });
      else resolve({ ok: true, seconds: Math.round(ms / 1000) });
    });
  });
}

/** Shows a folder in Finder or File Explorer. Best effort: nothing happens if it can't. */
function openFolder(dir) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  try { spawn(cmd, [dir], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* fine */ }
}

// ---------------------------------------------------------------- the app: play + host
const minutes = (s) => (s < 60 ? 'under a minute' : `${Math.round(s / 60)} min`);
const mb = (n) => `${Math.max(1, Math.round(n / 1048576))} MB`;

export function runApp({ server, token, base, overrides = {}, pollMs = 3000, helloMs = 15000, rescanMs, settleMs, openFolders = false, log = console.log }) {
  const site = server.replace(/\/+$/, '');
  const auth = { Authorization: `Bearer ${token}` };
  const shelfDir = path.join(base, 'My shelf');
  const downloadDir = path.join(base, 'Downloaded');
  const ctl = new AbortController();
  const hosts = new Map();          // shelf id -> runAgent handle
  const seen = new Set();           // launch requests already taken
  let busy = false;
  let fatal = null;
  let stopped = false;
  let found = findEmulators({ base, overrides });

  const call = async (method, p, body) => {
    const res = await fetch(site + p, {
      method, signal: ctl.signal, headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
    });
    let json = null; try { json = await res.json(); } catch { /* none */ }
    if (res.status === 401) throw Object.assign(new Error('This computer\'s key was refused. If you clicked "Download again" on the Devices page, use the newer kit. Otherwise download it again there.'), { fatal: true });
    return { status: res.status, json };
  };
  const report = (id, body) => call('POST', `/api/launcher/requests/${id}`, body).catch(() => ({ status: 0 }));

  let reported = null;
  async function hello() {
    found = findEmulators({ base, overrides });
    const now = describeEmulators();
    if (reported !== null && now !== reported) log(`Emulators changed. ${now}`);
    reported = now;
    const emulators = { dolphin: Boolean(found.dolphin), retroarch: Boolean(found.retroarch), cores: Object.fromEntries(Object.entries(found.cores).map(([k, v]) => [k, Boolean(v)])) };
    const r = await call('POST', '/api/launcher/hello', { emulators, version: VERSION });
    return r.json;
  }

  function describeEmulators() {
    const have = []; const missing = [];
    (found.dolphin ? have : missing).push('Dolphin');
    (found.retroarch ? have : missing).push('RetroArch');
    for (const [core, p] of Object.entries(found.cores)) (p ? have : missing).push(`${CORE_NAME[core]} core`);
    return `Found: ${have.join(', ') || 'no emulators yet'}.${missing.length ? ` Missing: ${missing.join(', ')}.` : ''}`;
  }

  async function download(r, dest) {
    const res = await fetch(`${site}/api/launcher/requests/${r.id}/file`, { headers: auth, signal: ctl.signal });
    if (res.status !== 200) {
      let msg = `The download failed (${res.status}).`;
      try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
      throw new Error(msg);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const part = dest + '.part';
    let got = 0; let last = 0; let cancelled = false;
    const count = new Transform({
      transform(chunk, enc, cb) {
        got += chunk.length;
        const now = Date.now();
        if (now - last > 2000) {
          last = now;
          report(r.id, { status: 'downloading', progress: Math.min(99, Math.floor((got / r.file.size) * 100)) })
            .then((x) => { if (x.status === 409) { cancelled = true; this.destroy(new Error('cancelled')); } });
        }
        cb(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(part));
    } catch (e) {
      fs.rmSync(part, { force: true });
      if (cancelled) throw Object.assign(new Error('Cancelled on the website.'), { cancelled: true });
      throw e;
    }
    if (fs.statSync(part).size !== r.file.size) { fs.rmSync(part, { force: true }); throw new Error('The download was cut off. Press Play to try again.'); }
    fs.renameSync(part, dest);
  }

  async function play(r) {
    const fail = async (message) => { log(`Could not open ${r.title}: ${message}`); await report(r.id, { status: 'failed', message }); };
    if (!r.file) return fail("The host's computer has no file for this game yet.");
    if (r.file.missing) return fail("The host's computer no longer has this file.");
    if (!/^[a-z0-9]+$/.test(r.console) || /[\\/\0]/.test(r.file.name) || r.file.name.startsWith('.')) return fail('That file name is not allowed.');
    found = findEmulators({ base, overrides });
    let file;
    if (r.local) {
      file = safePath(shelfDir, r.console, r.file.name);
      if (!file) return fail('The game is not in this computer\'s "My shelf" folder any more.');
    } else {
      file = path.join(downloadDir, r.console, r.file.name);
      if (!(isFile(file) && fs.statSync(file).size === r.file.size)) {
        if (!r.hostOnline) return fail("The host's computer is offline, and this game isn't downloaded here yet.");
        const up = await report(r.id, { status: 'downloading', progress: 0 });
        if (up.status === 409) { log(`${r.title} was cancelled on the website.`); return; }
        log(`Downloading ${r.title} (${mb(r.file.size)})...`);
        try { await download(r, file); } catch (e) {
          if (e.cancelled) { log(`${r.title} was cancelled on the website.`); return; }
          return fail(e.message);
        }
      }
    }
    const launch = launchCommand(found, r.console, file);
    if (launch.missing) return fail(launch.missing);
    const go = await report(r.id, { status: 'started' });
    if (go.status === 409) { log(`${r.title} was cancelled on the website.`); return; }
    log(`Opening ${r.title} in ${launch.name}. Close ${launch.name} when you're done.`);
    const result = await runEmulator(launch);
    if (!result.ok) return fail(result.message);
    await report(r.id, { status: 'done' });
    log(`${r.title} closed. Played ${minutes(result.seconds)}.`);
  }

  function syncHosting(list) {
    const want = new Map(list.map((l) => [l.id, l.name]));
    for (const [id, h] of hosts) {
      if (!want.has(id)) { hosts.delete(id); h.stop(); log('This computer no longer hosts that shelf.'); }
    }
    for (const [id, name] of want) {
      if (hosts.has(id)) continue;
      fs.mkdirSync(shelfDir, { recursive: true });
      if (!scan(shelfDir).length) {
        log(`Put the games you want to share in: ${shelfDir}`);
        log('One folder per console (wii, ngc, nes, snes, gb, gbc, gba). They show up a few seconds after they finish copying.');
        if (openFolders) openFolder(shelfDir);
      }
      const h = runAgent({ server: site, token, shelf: id, folder: shelfDir, rescanMs, settleMs, log: (m) => log(m.startsWith('Your shelf') ? m.replace('Your shelf', `"${name}"`) : m) });
      hosts.set(id, h);
      log(`Hosting "${name}" from the My shelf folder.`);
      h.ready.catch((e) => { log(`Could not host "${name}": ${e.message}`); hosts.delete(id); });
    }
  }

  async function loop() {
    let wait = 2000;
    let helloAt = 0;
    while (!stopped) {
      try {
        if (Date.now() - helloAt > helloMs) { await hello(); helloAt = Date.now(); }
        const { status, json } = await call('GET', '/api/launcher/pending');
        if (status !== 200) throw new Error(json?.error || `The server answered ${status}.`);
        wait = 2000;
        syncHosting(json.hosting || []);
        if (!busy) {
          const next = json.requests.find((r) => !seen.has(r.id));
          if (next) {
            seen.add(next.id);
            busy = true;
            play(next).catch((e) => log(`Something went wrong with ${next.title}: ${e.message}`)).finally(() => { busy = false; });
          }
        }
        await sleep(pollMs, ctl.signal);
      } catch (e) {
        if (stopped) break;
        if (e.fatal) { log(`Stopping: ${e.message}`); fatal = e; stopped = true; break; }
        if (e.name === 'AbortError') break;
        log(`Cannot reach the website (${e.cause?.code || e.message}). Trying again in ${wait / 1000}s.`);
        await sleep(wait, ctl.signal);
        wait = Math.min(wait * 2, 30000);
      }
    }
    for (const h of hosts.values()) await h.stop();
    hosts.clear();
  }

  const ready = (async () => {
    for (const d of [downloadDir, shelfDir]) fs.mkdirSync(d, { recursive: true });
    const hi = await hello();
    return { device: hi?.device, emulators: describeEmulators() };
  })();
  const done = ready.then(() => loop());

  return {
    ready,
    finished: done.then(() => { ctl.abort(); return fatal; }, (e) => { ctl.abort(); return e; }),
    async stop() {
      stopped = true;
      ctl.abort();
      await done.catch(() => {});
    },
  };
}

// ---------------------------------------------------------------- command line
/**
 * Settings come from the command line, then RETROSHELF_* variables, then retroshelf-host.json
 * next to this file (the host kit from the Manage page puts one there). A relative folder in
 * the JSON file is relative to the JSON file, so the kit's Games folder works wherever it is unzipped.
 */
export function loadSettings(argv = process.argv.slice(2), env = process.env, here = path.dirname(fileURLToPath(import.meta.url))) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) args[a.slice(2)] = argv[++i];
  }
  const file = args.config ? path.resolve(args.config)
    : ['retroshelf.json', 'retroshelf-host.json'].map((f) => path.join(here, f)).find((f) => fs.existsSync(f)) || path.join(here, 'retroshelf.json');
  let saved = {};
  if (fs.existsSync(file)) {
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`${path.basename(file)} is not readable. Download a new kit from your shelf's Manage page.`); }
  }
  const home = (p) => (p || '').replace(/^~(?=$|[\\/])/, os.homedir());
  let folder = home(args.folder || env.RETROSHELF_FOLDER || '');
  if (!folder && saved.folder) folder = path.resolve(path.dirname(file), home(saved.folder));
  return {
    server: args.server || env.RETROSHELF_SERVER || saved.server,
    token: args.token || env.RETROSHELF_TOKEN || saved.token,
    shelf: args.shelf || env.RETROSHELF_SHELF || saved.shelf,
    shelfName: saved.shelfName,
    device: args.shelf || args.folder ? undefined : saved.device,
    deviceName: saved.deviceName,
    base: path.dirname(file),
    emulators: saved.emulators || {},
    folder,
    kit: !args.folder && !env.RETROSHELF_FOLDER && Boolean(saved.folder),
    chunkBytes: args['chunk-mb'] ? Number(args['chunk-mb']) * 1048576 : undefined,
  };
}

async function mainApp(s) {
  console.log(`RetroShelf for "${s.deviceName || 'this computer'}".`);
  console.log(`Folder: ${s.base}`);
  console.log('Leave this window open. Close it, or press Ctrl+C, to disconnect this computer.');
  console.log('');
  const app = runApp({ server: s.server, token: s.token, base: s.base, overrides: s.emulators, openFolders: true });
  let quitting = false;
  const quit = async () => {
    if (quitting) return;
    quitting = true;
    console.log('Disconnecting...');
    await app.stop();
    process.exit(0);
  };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
  process.on('SIGHUP', quit);   // the Terminal or Command Prompt window was closed
  try {
    const r = await app.ready;
    console.log('Connected. Press Play on a game on the website, pick this computer, and it opens here.');
    console.log(r.emulators);
    console.log('');
  } catch (e) {
    console.error(`Could not connect: ${e.message}`);
    process.exit(1);
  }
  const e = await app.finished;
  if (e && !quitting) process.exit(1);
}

/** The older way: one shelf, from a folder given on the command line. */
function mainHost(s) {
  if (!s.server || !s.token || !s.shelf || !s.folder) {
    console.error('Usage: node retroshelf-host.mjs --server https://your-link --token rsd_... --shelf 3 --folder ~/Games');
    console.error('Or download the host kit from your shelf\'s Manage page, which needs no typing.');
    process.exit(1);
  }
  // The kit's Games folder comes with the zip, but make it if someone deleted it.
  if (s.kit && !fs.existsSync(s.folder)) fs.mkdirSync(s.folder, { recursive: true });
  if (!fs.existsSync(s.folder) || !fs.statSync(s.folder).isDirectory()) { console.error(`The folder "${s.folder}" does not exist.`); process.exit(1); }
  const agent = runAgent({ server: s.server, token: s.token, shelf: s.shelf, folder: s.folder, chunkBytes: s.chunkBytes });
  agent.ready.catch((e) => { console.error(`Could not start: ${e.message}`); process.exit(1); });
  agent.finished.then((e) => { if (e && !quitting) process.exit(1); }, () => {});
  let quitting = false;
  const quit = async () => {
    if (quitting) return;
    quitting = true;
    console.log('Taking the shelf offline...');
    await agent.stop();
    process.exit(0);
  };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
  process.on('SIGHUP', quit);   // the Terminal or Command Prompt window was closed
  console.log(`RetroShelf host${s.shelfName ? ` for "${s.shelfName}"` : ''}.`);
  console.log(`Games folder: ${s.folder}`);
  console.log('Leave this window open while people use your shelf. Close it or press Ctrl+C to take the shelf offline.');
  console.log('');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let s;
  try { s = loadSettings(); } catch (e) { console.error(e.message); process.exit(1); }
  if (s.device && s.server && s.token) mainApp(s);
  else mainHost(s);
}
