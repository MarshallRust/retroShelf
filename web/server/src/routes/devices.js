import crypto from 'node:crypto';
import { Router } from 'express';
import { config } from '../config.js';
import { query, tx } from '../db.js';
import { hashToken, requireAuth } from '../auth.js';
import { HttpError, ah, id, int, text } from '../util.js';
import { endPlay } from '../loans.js';
import { buildAppKit, KIT_OS } from '../appkit.js';
import { downloadable, sendFile } from './host.js';

const PLATFORMS = ['windows', 'mac', 'linux', 'other'];
export const APP_ONLINE_SECONDS = 30;
const deviceJson = (d) => ({
  id: d.id, name: d.name, platform: d.platform, lastSeenAt: d.last_seen_at, createdAt: d.created_at,
  hasApp: d.has_app,
  app: d.has_app ? {
    online: Boolean(d.app_seen_at && Date.now() - new Date(d.app_seen_at).getTime() < APP_ONLINE_SECONDS * 1000),
    seenAt: d.app_seen_at,
    emulators: d.app_info?.emulators || null,
    version: d.app_info?.version || null,
  } : null,
  hosts: d.hosts_id ? { id: d.hosts_id, name: d.hosts_name } : null,
});
const DEVICE_SQL = `SELECT d.*, l.id AS hosts_id, l.name AS hosts_name FROM devices d LEFT JOIN libraries l ON l.host_device_id = d.id`;

/** Where the RetroShelf app should connect: PUBLIC_URL, else the page's own address. */
function siteAddress(req) {
  if (config.publicUrl) return config.publicUrl;
  const origin = req.headers.origin;
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  return `${req.protocol}://${req.get('host')}`;
}

function sendKit(req, res, device, token, os) {
  const { fileName, data } = buildAppKit({ os, server: siteAddress(req), token, device: device.id, deviceName: device.name });
  res.set({
    'Content-Type': 'application/zip',
    'Content-Length': data.length,
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Cache-Control': 'no-store',
    'X-Device-Id': String(device.id),
  });
  res.end(data);
}

const newToken = () => 'rsd_' + crypto.randomBytes(24).toString('base64url');

// ---------------------------------------------------------------- /api/devices (your computers)
export const devicesRouter = Router();
devicesRouter.use(requireAuth);

devicesRouter.get('/', ah(async (req, res) => {
  const { rows } = await query(`${DEVICE_SQL} WHERE d.user_id = $1 ORDER BY lower(d.name)`, [req.user.id]);
  res.json({ devices: rows.map(deviceJson) });
}));

devicesRouter.post('/', ah(async (req, res) => {
  const name = text(req.body?.name, { field: 'Name', required: true, max: 40 });
  const platform = PLATFORMS.includes(req.body?.platform) ? req.body.platform : 'other';
  const { rows: [{ n }] } = await query('SELECT count(*)::int AS n FROM devices WHERE user_id = $1', [req.user.id]);
  if (n >= 10) throw new HttpError(400, 'You can register up to 10 computers.');
  const token = newToken();
  const { rows: [d] } = await query(
    'INSERT INTO devices (user_id, name, platform, token_hash) VALUES ($1, $2, $3, $4) RETURNING *, NULL AS hosts_id',
    [req.user.id, name, platform, hashToken(token)]);
  // The token is for the RetroShelf launcher on that computer. It is shown once and only its hash is kept.
  res.status(201).json({ device: deviceJson(d), token });
}));

// "Add this computer": a new computer plus the RetroShelf app kit for it, with its key built in.
devicesRouter.post('/kit', ah(async (req, res) => {
  const name = text(req.body?.name, { field: 'Name', required: true, max: 40 });
  const os = req.body?.os;
  if (!KIT_OS[os]) throw new HttpError(400, 'Choose mac or windows.');
  // From a shelf's Manage page: this new computer hosts that shelf straight away.
  const hostShelf = req.body?.hostShelf == null ? null : id(req.body.hostShelf, 'shelf');
  const token = newToken();
  const device = await tx(async (c) => {
    await c.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);   // the limit below holds under races
    const { rows: [{ n }] } = await c.query('SELECT count(*)::int AS n FROM devices WHERE user_id = $1', [req.user.id]);
    if (n >= 10) throw new HttpError(400, 'You can register up to 10 computers. Remove one first.');
    if (hostShelf) {
      const { rows: [l] } = await c.query('SELECT id FROM libraries WHERE id = $1 AND owner_id = $2', [hostShelf, req.user.id]);
      if (!l) throw new HttpError(404, 'No such shelf of yours.');
    }
    const { rows: [d] } = await c.query(
      'INSERT INTO devices (user_id, name, platform, token_hash, has_app) VALUES ($1, $2, $3, $4, true) RETURNING *',
      [req.user.id, name, os, hashToken(token)]);
    if (hostShelf) await c.query('UPDATE libraries SET host_device_id = $2, host_seen_at = NULL WHERE id = $1', [hostShelf, d.id]);
    return d;
  });
  sendKit(req, res, device, token, os);
}));

// "Download again": a fresh kit for a computer you already added. The old kit's key stops working.
devicesRouter.post('/:id/kit', ah(async (req, res) => {
  const devId = id(req.params.id, 'device');
  const os = req.body?.os;
  if (!KIT_OS[os]) throw new HttpError(400, 'Choose mac or windows.');
  const token = newToken();
  const { rows: [d] } = await query(
    'UPDATE devices SET token_hash = $3, has_app = true, platform = $4 WHERE id = $1 AND user_id = $2 RETURNING *',
    [devId, req.user.id, hashToken(token), os]);
  if (!d) throw new HttpError(404, 'No such device.');
  sendKit(req, res, d, token, os);
}));

devicesRouter.patch('/:id', ah(async (req, res) => {
  const devId = id(req.params.id, 'device');
  const name = text(req.body?.name, { field: 'Name', required: true, max: 40 });
  const platform = PLATFORMS.includes(req.body?.platform) ? req.body.platform : null;
  const { rows: [d] } = await query(
    'UPDATE devices SET name = $3, platform = COALESCE($4, platform) WHERE id = $1 AND user_id = $2 RETURNING id',
    [devId, req.user.id, name, platform]);
  if (!d) throw new HttpError(404, 'No such device.');
  const { rows: [row] } = await query(`${DEVICE_SQL} WHERE d.id = $1`, [devId]);
  res.json({ device: deviceJson(row) });
}));

devicesRouter.delete('/:id', ah(async (req, res) => {
  const devId = id(req.params.id, 'device');
  const { rowCount } = await query('DELETE FROM devices WHERE id = $1 AND user_id = $2', [devId, req.user.id]);
  if (!rowCount) throw new HttpError(404, 'No such device.');
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- launch requests
export const launchRouter = Router();
launchRouter.use(requireAuth);

launchRouter.get('/', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT r.id, r.status, r.progress, r.message, r.created_at, r.updated_at, g.id AS game_id, g.title, c.slug AS console_slug,
            d.name AS device, d.id AS device_id
       FROM launch_requests r JOIN games g ON g.id = r.game_id JOIN consoles c ON c.id = g.console_id
       JOIN devices d ON d.id = r.device_id
      WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT 20`, [req.user.id]);
  res.json({
    requests: rows.map((r) => ({
      id: r.id, status: r.status, progress: r.progress, message: r.message, createdAt: r.created_at, updatedAt: r.updated_at,
      gameId: r.game_id, title: r.title, console: r.console_slug, device: r.device, deviceId: r.device_id,
    })),
  });
}));

// Stop playing (or cancel a request that hasn't started). Returns the copy too.
launchRouter.post('/:id/stop', ah(async (req, res) => {
  const reqId = id(req.params.id, 'launch request');
  await tx(async (c) => {
    const { rows: [r] } = await c.query('SELECT game_id FROM launch_requests WHERE id = $1 AND user_id = $2', [reqId, req.user.id]);
    if (!r) throw new HttpError(404, 'No such launch request.');
    await endPlay(c, req.user.id, r.game_id);
  });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- history
export const historyRouter = Router();
historyRouter.use(requireAuth);

historyRouter.get('/', ah(async (req, res) => {
  // Only games from libraries you are still in.
  const base = `FROM play_sessions ps
       JOIN games g ON g.id = ps.game_id
       JOIN consoles c ON c.id = g.console_id
       JOIN libraries l ON l.id = g.library_id
       JOIN memberships m ON m.library_id = l.id AND m.user_id = ps.user_id AND m.status = 'accepted'
      WHERE ps.user_id = $1`;
  const [recent, totals, playing] = await Promise.all([
    query(
      `SELECT DISTINCT ON (g.id) g.id AS game_id, g.title, g.cover_file, c.slug AS console_slug, l.id AS library_id, l.name AS library_name,
              ps.started_at AS last_played
         ${base} ORDER BY g.id, ps.started_at DESC`, [req.user.id]),
    query(
      `SELECT g.id AS game_id, g.title, c.slug AS console_slug, l.name AS library_name,
              coalesce(sum(ps.seconds), 0)::int AS seconds, count(*)::int AS sessions, max(ps.started_at) AS last_played
         ${base} GROUP BY g.id, c.slug, l.name ORDER BY seconds DESC, last_played DESC`, [req.user.id]),
    query(
      `SELECT ps.id, g.id AS game_id, g.title, d.name AS device, ps.started_at, ps.launch_request_id
         FROM play_sessions ps JOIN games g ON g.id = ps.game_id LEFT JOIN devices d ON d.id = ps.device_id
        WHERE ps.user_id = $1 AND ps.ended_at IS NULL ORDER BY ps.started_at DESC`, [req.user.id]),
  ]);
  const recentSorted = recent.rows.sort((a, b) => new Date(b.last_played) - new Date(a.last_played)).slice(0, 12);
  res.json({
    continuePlaying: recentSorted.map((r) => ({
      gameId: r.game_id, title: r.title, console: r.console_slug, libraryId: r.library_id, library: r.library_name,
      cover: r.cover_file ? `/covers/${r.cover_file}` : null, lastPlayed: r.last_played,
    })),
    totals: totals.rows.map((r) => ({
      gameId: r.game_id, title: r.title, console: r.console_slug, library: r.library_name,
      seconds: r.seconds, sessions: r.sessions, lastPlayed: r.last_played,
    })),
    playingNow: playing.rows.map((r) => ({ id: r.id, gameId: r.game_id, title: r.title, device: r.device, startedAt: r.started_at, launchRequestId: r.launch_request_id })),
  });
}));

// ---------------------------------------------------------------- launcher API (the RetroShelf app on one of your computers)
export const launcherRouter = Router();
launcherRouter.use(ah(async (req, res, next) => {
  const m = /^Bearer (rsd_[A-Za-z0-9_-]+)$/.exec(req.headers.authorization || '');
  if (!m) throw new HttpError(401, 'Send the device token as a Bearer token.');
  const { rows: [d] } = await query(
    `UPDATE devices SET last_seen_at = now(), app_seen_at = CASE WHEN has_app THEN now() ELSE app_seen_at END
      WHERE token_hash = $1 RETURNING id, user_id, name, has_app`, [hashToken(m[1])]);
  if (!d) throw new HttpError(401, 'Unknown device token.');
  req.device = d;
  next();
}));

const EMULATOR_KEYS = ['dolphin', 'retroarch', 'mesen'];
const CORE_KEYS = ['mesen_libretro', 'snes9x_libretro', 'mgba_libretro'];

// The app says hello when it starts and every minute: which emulators and cores it found.
launcherRouter.post('/hello', ah(async (req, res) => {
  const found = req.body?.emulators || {};
  const emulators = {};
  for (const k of EMULATOR_KEYS) emulators[k] = Boolean(found[k]);
  emulators.cores = {};
  for (const k of CORE_KEYS) emulators.cores[k] = Boolean(found.cores?.[k]);
  const version = typeof req.body?.version === 'string' ? req.body.version.slice(0, 20) : null;
  await query('UPDATE devices SET app_info = $2 WHERE id = $1', [req.device.id, JSON.stringify({ emulators, version })]);
  res.json({ ok: true, device: { id: req.device.id, name: req.device.name } });
}));

// What this computer should do: games to open, and the shelf it hosts (if any).
launcherRouter.get('/pending', ah(async (req, res) => {
  const [requests, hosting] = await Promise.all([
    query(
      `SELECT r.id, r.status, g.id AS game_id, g.title, g.region, g.file_name, g.file_size, g.file_missing,
              c.slug AS console_slug, u.username, l.id AS library_id, l.owner_id, l.host_device_id,
              (l.host_seen_at > now() - interval '90 seconds') AS host_online
         FROM launch_requests r JOIN games g ON g.id = r.game_id JOIN consoles c ON c.id = g.console_id
         JOIN users u ON u.id = r.user_id JOIN libraries l ON l.id = g.library_id
        WHERE r.device_id = $1 AND r.status IN ('pending', 'downloading') ORDER BY r.id`, [req.device.id]),
    query('SELECT id, name FROM libraries WHERE host_device_id = $1 AND owner_id = $2', [req.device.id, req.device.user_id]),
  ]);
  res.json({
    requests: requests.rows.map((r) => ({
      id: r.id, status: r.status, gameId: r.game_id, title: r.title, region: r.region, console: r.console_slug, user: r.username,
      file: r.file_name ? { name: r.file_name, size: Number(r.file_size), missing: r.file_missing } : null,
      // The shelf is hosted from this very computer, so the game is already here in "My shelf".
      local: r.host_device_id === req.device.id && r.owner_id === req.device.user_id,
      hostOnline: Boolean(r.host_online),
    })),
    hosting: req.device.has_app ? hosting.rows.map((l) => ({ id: l.id, name: l.name })) : [],
  });
}));

// The app reports progress: downloading (with a percent), started, done, or failed (with a reason).
launcherRouter.post('/requests/:id', ah(async (req, res) => {
  const reqId = id(req.params.id, 'launch request');
  const status = req.body?.status;
  if (!['downloading', 'started', 'done', 'failed'].includes(status)) throw new HttpError(400, 'status must be downloading, started, done or failed.');
  const progress = status === 'downloading' ? int(req.body?.progress ?? 0, { field: 'progress', min: 0, max: 100 }) : null;
  const message = typeof req.body?.message === 'string' ? req.body.message.slice(0, 300) : null;
  const out = await tx(async (c) => {
    const { rows: [r] } = await c.query(
      'SELECT id, status, game_id, user_id FROM launch_requests WHERE id = $1 AND device_id = $2 FOR UPDATE', [reqId, req.device.id]);
    if (!r) throw new HttpError(404, 'No such launch request for this device.');
    const live = ['pending', 'downloading', 'started'];
    if (!live.includes(r.status)) return { stale: r.status };     // cancelled or finished on the website: the app stops
    if (status === 'started' && r.status !== 'started') {
      // The clock starts when the game opens, not while it downloads.
      await c.query('UPDATE play_sessions SET started_at = now() WHERE launch_request_id = $1 AND ended_at IS NULL', [reqId]);
    }
    if (status === 'failed') {
      await c.query('UPDATE play_sessions SET ended_at = now(), seconds = 0 WHERE launch_request_id = $1 AND ended_at IS NULL', [reqId]);
    }
    await c.query('UPDATE launch_requests SET status = $2, progress = $3, message = $4, updated_at = now() WHERE id = $1',
      [reqId, status, progress, message]);
    if (status === 'done') await endPlay(c, r.user_id, r.game_id);
    return { status };
  });
  if (out.stale) return res.status(409).json({ error: `That request was ${out.stale} on the website.`, status: out.stale });
  res.json({ ok: true, status: out.status });
}));

// The game file for a request, relayed from the computer that hosts its shelf.
launcherRouter.get('/requests/:id/file', ah(async (req, res) => {
  const reqId = id(req.params.id, 'launch request');
  const { rows: [r] } = await query(
    "SELECT game_id, user_id FROM launch_requests WHERE id = $1 AND device_id = $2 AND status IN ('pending', 'downloading')",
    [reqId, req.device.id]);
  if (!r) throw new HttpError(404, 'That request is not waiting for a download.');
  const game = await downloadable(r.game_id, r.user_id);
  sendFile(game, res);
}));

export { config };
