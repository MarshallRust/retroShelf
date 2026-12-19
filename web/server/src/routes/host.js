import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { query, tx } from '../db.js';
import { hashToken } from '../auth.js';
import { gameFor } from '../access.js';
import { HttpError, ah, id, int } from '../util.js';
import { ONLINE_SECONDS, fail, finish, getTransfer, poll, receiveChunk, startTransfer } from '../relay.js';

const AGENT_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'host-agent', 'retroshelf-host.mjs');
const MAX_GAMES = 500;

export const hostRouter = Router();

// The host program is public so anyone can download it from the Downloads page.
hostRouter.get('/agent.mjs', (req, res) => {
  if (!fs.existsSync(AGENT_FILE)) return res.status(404).json({ error: 'The host program is not on this server.' });
  res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Disposition': 'attachment; filename="retroshelf-host.mjs"' });
  fs.createReadStream(AGENT_FILE).pipe(res);
});

// Everything below is the host program talking, with a device token (rsd_...), not a cookie.
hostRouter.use(ah(async (req, res, next) => {
  const m = /^Bearer (rsd_[A-Za-z0-9_-]+)$/.exec(req.headers.authorization || '');
  if (!m) throw new HttpError(401, 'Send the device token as a Bearer token.');
  const { rows: [d] } = await query('UPDATE devices SET last_seen_at = now() WHERE token_hash = $1 RETURNING id, user_id', [hashToken(m[1])]);
  if (!d) throw new HttpError(401, 'Unknown device token.');
  req.device = d;
  next();
}));

/** The shelf must belong to the device's owner. Marks this device as the host and the shelf as seen. */
async function hostedShelf(req, shelfId) {
  const { rows: [l] } = await query(
    `SELECT l.id, l.host_device_id, d.has_app AS host_has_app, d.name AS host_name
       FROM libraries l LEFT JOIN devices d ON d.id = l.host_device_id WHERE l.id = $1 AND l.owner_id = $2`,
    [shelfId, req.device.user_id]);
  if (!l) throw new HttpError(404, 'No such shelf for this account.');
  // A shelf whose Manage page picked a computer with the RetroShelf app is hosted from that computer only.
  if (l.host_device_id && l.host_device_id !== req.device.id && l.host_has_app) {
    throw new HttpError(409, `This shelf is hosted from ${l.host_name}. Change that on the shelf's Manage page.`);
  }
  try {
    await query('UPDATE libraries SET host_device_id = $2, host_seen_at = now() WHERE id = $1', [l.id, req.device.id]);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'This computer already hosts another shelf. One computer hosts one shelf.');
    throw e;
  }
  return l.id;
}

const cleanName = (v) => {
  if (typeof v !== 'string' || !v || v.length > 255 || /[\\/\0]/.test(v) || v.startsWith('.')) return null;
  return v;
};

hostRouter.post('/sync', ah(async (req, res) => {
  const shelfId = await hostedShelf(req, id(req.body?.shelf, 'shelf'));
  const list = Array.isArray(req.body?.games) ? req.body.games : null;
  if (!list || list.length > 5000) throw new HttpError(400, 'Send games as a list of up to 5000 files.');
  const { rows: consoles } = await query('SELECT id, slug FROM consoles');
  const byslug = Object.fromEntries(consoles.map((c) => [c.slug, c.id]));
  const out = await tx(async (c) => {
    const r = { added: 0, attached: 0, updated: 0, missing: 0, skipped: 0 };
    const keep = [];
    let { rows: [{ n }] } = await c.query('SELECT count(*)::int AS n FROM games WHERE library_id = $1', [shelfId]);
    for (const g of list) {
      const cid = byslug[g?.console];
      const fileName = cleanName(g?.fileName);
      const size = Number.isInteger(g?.size) && g.size >= 0 && g.size <= 2e12 ? g.size : null;
      const title = typeof g?.title === 'string' ? g.title.trim().slice(0, 100) : '';
      const region = typeof g?.region === 'string' && g.region.trim() ? g.region.trim().slice(0, 20) : null;
      if (!cid || !fileName || size === null || !title) { r.skipped++; continue; }
      keep.push([cid, fileName]);
      const upd = await c.query(
        'UPDATE games SET file_size = $4, file_missing = false WHERE library_id = $1 AND console_id = $2 AND file_name = $3', [shelfId, cid, fileName, size]);
      if (upd.rowCount) { r.updated++; continue; }
      const att = await c.query(
        `UPDATE games SET file_name = $4, file_size = $5, file_missing = false
          WHERE id = (SELECT id FROM games WHERE library_id = $1 AND console_id = $2 AND regexp_replace(lower(title), '[^a-z0-9]', '', 'g') = regexp_replace(lower($3), '[^a-z0-9]', '', 'g') AND file_name IS NULL ORDER BY id LIMIT 1)`,
        [shelfId, cid, title, fileName, size]);
      if (att.rowCount) { r.attached++; continue; }
      if (n >= MAX_GAMES) { r.skipped++; continue; }
      await c.query(
        'INSERT INTO games (library_id, console_id, title, region, copies, file_name, file_size) VALUES ($1, $2, $3, $4, 1, $5, $6)',
        [shelfId, cid, title, region, fileName, size]);
      n++; r.added++;
    }
    const { rows: have } = await c.query('SELECT id, console_id, file_name FROM games WHERE library_id = $1 AND file_name IS NOT NULL AND NOT file_missing', [shelfId]);
    const kept = new Set(keep.map(([a, b]) => `${a}/${b}`));
    for (const g of have) {
      if (!kept.has(`${g.console_id}/${g.file_name}`)) { await c.query('UPDATE games SET file_missing = true WHERE id = $1', [g.id]); r.missing++; }
    }
    return r;
  });
  res.json(out);
}));

hostRouter.post('/offline', ah(async (req, res) => {
  const shelfId = id(req.body?.shelf, 'shelf');
  await query(
    `UPDATE libraries SET host_seen_at = least(host_seen_at, now() - make_interval(secs => $4))
      WHERE id = $1 AND owner_id = $2 AND host_device_id = $3`, [shelfId, req.device.user_id, req.device.id, ONLINE_SECONDS + 1]);
  res.json({ ok: true });
}));

hostRouter.get('/poll', ah(async (req, res) => {
  const shelfId = await hostedShelf(req, id(req.query.shelf, 'shelf'));
  poll(shelfId, res);
}));

/** The transfer must exist and belong to a shelf this device's owner owns. */
async function ownTransfer(req) {
  const t = getTransfer(String(req.params.tid || ''));
  if (!t) throw new HttpError(404, 'That download is not waiting any more.');
  const { rows: [l] } = await query('SELECT 1 FROM libraries WHERE id = $1 AND owner_id = $2', [t.shelfId, req.device.user_id]);
  if (!l) throw new HttpError(404, 'That download is not waiting any more.');
  return t;
}

hostRouter.put('/transfers/:tid/chunk/:n', ah(async (req, res) => {
  const t = await ownTransfer(req);
  receiveChunk(t, int(req.params.n, { field: 'Chunk', min: 0, max: 1e7, required: true }), req, res);
}));

hostRouter.post('/transfers/:tid/done', ah(async (req, res) => {
  finish(await ownTransfer(req), res);
}));

hostRouter.post('/transfers/:tid/fail', ah(async (req, res) => {
  const t = await ownTransfer(req);
  const why = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 120) : 'unknown';
  fail(t, 502, `The host's computer could not send that file (${why}).`);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- member side (used by /api/games/:id/download)
/** Throws an HttpError that says why this person can't download this game right now. */
export async function downloadable(gameId, userId) {
  const game = await gameFor(gameId, userId);
  if (!game.file_name) throw new HttpError(409, "This game has no file on the host's computer yet. The owner needs to run the host program.");
  if (game.file_missing) throw new HttpError(409, "The host's computer no longer has this file.");
  const { rows: [l] } = await query(`SELECT host_seen_at > now() - make_interval(secs => $2) AS online FROM libraries WHERE id = $1`, [game.library_id, ONLINE_SECONDS]);
  if (!l?.online) throw new HttpError(409, "The host's computer is offline. Try again when it is on.");
  if (game.role !== 'owner') {
    const { rows: [loan] } = await query(
      'SELECT 1 FROM loans WHERE game_id = $1 AND user_id = $2 AND returned_at IS NULL AND due_at > now()', [gameId, userId]);
    if (!loan) throw new HttpError(403, 'Check out a copy first, then download it.');
  }
  return game;
}

export function sendFile(game, res) {
  const r = startTransfer({ shelfId: game.library_id, gameId: game.id, console: game.console_slug, fileName: game.file_name, size: Number(game.file_size), res });
  if (r.error) throw new HttpError(429, r.error);
}
