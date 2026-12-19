import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { query, tx } from '../db.js';
import { gameFor, memberOf, ownerOf } from '../access.js';
import { requireAuth } from '../auth.js';
import { HttpError, ah, id, int, text } from '../util.js';
import { checkout, endPlay, openLoan, settleGame } from '../loans.js';
import { downloadable, sendFile } from './host.js';

const COVER_DIR = path.join(config.uploadDir, 'covers');
fs.mkdirSync(COVER_DIR, { recursive: true });
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

const upload = multer({
  storage: multer.diskStorage({
    destination: COVER_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + EXT[file.mimetype]),
  }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Covers must be PNG, JPEG, WebP or GIF.'))),
});
// JSON bodies are parsed by express.json(); multipart (with a cover) by multer. Either lands in req.body.
const coverUpload = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();
  upload.single('cover')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(new HttpError(400, 'Covers can be up to 2 MB.'));
    if (err) return next(err);
    // The browser says what the file is; check the first bytes agree.
    if (req.file && !looksLikeImage(req.file.path, req.file.mimetype)) {
      fs.unlink(req.file.path, () => {});
      req.file = undefined;
      return next(new HttpError(400, 'That file is not a real image.'));
    }
    next();
  });
};
function looksLikeImage(file, mime) {
  const fd = fs.openSync(file, 'r');
  const b = Buffer.alloc(12);
  fs.readSync(fd, b, 0, 12, 0);
  fs.closeSync(fd);
  if (mime === 'image/png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === 'image/gif') return b.subarray(0, 4).toString('latin1') === 'GIF8';
  if (mime === 'image/webp') return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP';
  return false;
}
const dropCover = (file) => { if (file && /^[a-f0-9]{32}\.(png|jpg|webp|gif)$/.test(file)) fs.unlink(path.join(COVER_DIR, file), () => {}); };

const GAME_SQL = `
  SELECT g.id, g.library_id, g.title, g.region, g.year, g.cover_file, g.copies, g.notes, g.created_at,
         g.file_name, g.file_size, g.file_missing,
         (SELECT x.host_seen_at > now() - interval '90 seconds' FROM libraries x WHERE x.id = g.library_id) AS host_online,
         c.slug AS console_slug, c.name AS console_name,
         (SELECT count(*)::int FROM loans l WHERE l.game_id = g.id AND l.returned_at IS NULL AND l.due_at > now()) AS copies_out,
         (SELECT count(*)::int FROM waitlist w WHERE w.game_id = g.id) AS waiting,
         (SELECT l.due_at FROM loans l WHERE l.game_id = g.id AND l.user_id = $2 AND l.returned_at IS NULL AND l.due_at > now()) AS my_due_at,
         (SELECT l.id FROM loans l WHERE l.game_id = g.id AND l.user_id = $2 AND l.returned_at IS NULL AND l.due_at > now()) AS my_loan_id,
         (SELECT count(*)::int FROM waitlist a WHERE a.game_id = g.id
             AND a.id <= (SELECT b.id FROM waitlist b WHERE b.game_id = g.id AND b.user_id = $2)) AS my_position,
         (SELECT coalesce(sum(ps.seconds), 0)::int FROM play_sessions ps WHERE ps.game_id = g.id AND ps.user_id = $2) AS my_seconds,
         (SELECT coalesce(sum(ps.seconds), 0)::int FROM play_sessions ps WHERE ps.game_id = g.id) AS total_seconds
    FROM games g JOIN consoles c ON c.id = g.console_id`;

export const gameJson = (r) => ({
  id: r.id, libraryId: r.library_id, title: r.title, console: r.console_slug, consoleName: r.console_name,
  region: r.region, year: r.year, notes: r.notes,
  cover: r.cover_file ? `/covers/${r.cover_file}` : null,
  copies: r.copies, copiesOut: r.copies_out, available: Math.max(0, r.copies - r.copies_out), waiting: r.waiting,
  myLoan: r.my_loan_id ? { id: r.my_loan_id, dueAt: r.my_due_at } : null,
  myWaitPosition: r.my_position || null,
  mySeconds: r.my_seconds, totalSeconds: r.total_seconds,
  // The file itself stays on the host's computer. These say whether it can be downloaded right now.
  file: r.file_name ? { size: Number(r.file_size), missing: r.file_missing } : null,
  hostOnline: Boolean(r.host_online),
});

const SORTS = {
  title: 'lower(g.title)',
  year: 'g.year DESC NULLS LAST, lower(g.title)',
  recent: 'g.created_at DESC, g.id DESC',
  popular: 'total_seconds DESC, lower(g.title)',
  console: 'c.name, lower(g.title)',
};

async function fullGame(gameId, userId) {
  const { rows: [r] } = await query(`${GAME_SQL} WHERE g.id = $1`, [gameId, userId]);
  return gameJson(r);
}

async function consoleId(slug) {
  const { rows: [c] } = await query('SELECT id FROM consoles WHERE slug = $1', [String(slug || '')]);
  if (!c) throw new HttpError(400, 'Pick a console from the list.');
  return c.id;
}

function gameFields(body, { creating }) {
  const f = {};
  if (creating || body.title !== undefined) f.title = text(body.title, { field: 'Title', required: true, max: 100 });
  if (body.region !== undefined) f.region = text(body.region, { field: 'Region', max: 20 }) || null;
  if (body.year !== undefined) f.year = int(body.year, { field: 'Year', min: 1970, max: 2100 });
  if (creating || body.copies !== undefined) f.copies = int(body.copies ?? 1, { field: 'Copies', min: 1, max: 20, required: true });
  if (body.notes !== undefined) f.notes = text(body.notes, { field: 'Notes', max: 500 });
  return f;
}

// ---------------------------------------------------------------- /api/libraries/:id/games
export const libraryGamesRouter = Router({ mergeParams: true });
libraryGamesRouter.use(requireAuth);

libraryGamesRouter.get('/', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  await memberOf(libId, req.user.id);
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 60) : '';
  const consoleSlug = typeof req.query.console === 'string' && req.query.console ? req.query.console : null;
  const sort = SORTS[req.query.sort] || SORTS.title;
  const { rows } = await query(
    `${GAME_SQL}
      WHERE g.library_id = $1
        AND ($3::text = '' OR g.title ILIKE '%' || replace(replace(replace($3, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%')
        AND ($4::text IS NULL OR c.slug = $4)
      ORDER BY ${sort}`,
    [libId, req.user.id, search, consoleSlug]);
  res.json({ games: rows.map(gameJson) });
}));

libraryGamesRouter.post('/', coverUpload, ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  try {
    await ownerOf(libId, req.user.id);
    const { rows: [{ n }] } = await query('SELECT count(*)::int AS n FROM games WHERE library_id = $1', [libId]);
    if (n >= 500) throw new HttpError(400, 'A shelf can hold up to 500 games.');
    const f = gameFields(req.body || {}, { creating: true });
    const cid = await consoleId(req.body?.console);
    const { rows: [g] } = await query(
      `INSERT INTO games (library_id, console_id, title, region, year, copies, notes, cover_file)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [libId, cid, f.title, f.region ?? null, f.year ?? null, f.copies, f.notes ?? '', req.file?.filename ?? null]);
    res.status(201).json({ game: await fullGame(g.id, req.user.id) });
  } catch (err) {
    dropCover(req.file?.filename);
    throw err;
  }
}));

// ---------------------------------------------------------------- /api/games/:id
export const gamesRouter = Router();
gamesRouter.use(requireAuth);

gamesRouter.get('/:id', ah(async (req, res) => {
  const gameId = id(req.params.id, 'game');
  const g = await gameFor(gameId, req.user.id);
  await tx((c) => settleGame(c, gameId));            // expired loans free up, waiters move up
  const game = await fullGame(gameId, req.user.id);
  const lib = await memberOf(g.library_id, req.user.id);
  res.json({ game, library: { id: lib.id, name: lib.name, role: lib.role } });
}));

gamesRouter.patch('/:id', coverUpload, ah(async (req, res) => {
  const gameId = id(req.params.id, 'game');
  let oldCover = null;
  try {
    const g = await gameFor(gameId, req.user.id);
    if (g.role !== 'owner') throw new HttpError(403, 'Only the shelf owner can edit games.');
    oldCover = g.cover_file;
    const body = req.body || {};
    const f = gameFields(body, { creating: false });
    const cid = body.console !== undefined ? await consoleId(body.console) : null;
    const removeCover = body.removeCover === true || body.removeCover === 'true';
    await tx(async (c) => {
      await c.query(
        `UPDATE games SET title = COALESCE($2, title), region = CASE WHEN $3 THEN $4 ELSE region END,
                year = CASE WHEN $5 THEN $6 ELSE year END, copies = COALESCE($7, copies), notes = COALESCE($8, notes),
                console_id = COALESCE($9, console_id),
                cover_file = CASE WHEN $10::text IS NOT NULL THEN $10 WHEN $11 THEN NULL ELSE cover_file END
          WHERE id = $1`,
        [gameId, f.title ?? null, 'region' in f, f.region ?? null, 'year' in f, f.year ?? null,
          f.copies ?? null, f.notes ?? null, cid, req.file?.filename ?? null, removeCover]);
      await settleGame(c, gameId);                   // more copies means waiters can be served now
    });
    if (req.file || removeCover) dropCover(oldCover);
    res.json({ game: await fullGame(gameId, req.user.id) });
  } catch (err) {
    dropCover(req.file?.filename);
    throw err;
  }
}));

gamesRouter.delete('/:id', ah(async (req, res) => {
  const gameId = id(req.params.id, 'game');
  const g = await gameFor(gameId, req.user.id);
  if (g.role !== 'owner') throw new HttpError(403, 'Only the shelf owner can delete games.');
  await query('DELETE FROM games WHERE id = $1', [gameId]);
  dropCover(g.cover_file);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- checkout, return, waitlist
gamesRouter.get('/:id/download-check', ah(async (req, res) => {
  const g = await downloadable(id(req.params.id, 'game'), req.user.id);
  res.json({ ok: true, fileName: g.file_name, size: Number(g.file_size) });
}));

gamesRouter.get('/:id/download', ah(async (req, res) => {
  sendFile(await downloadable(id(req.params.id, 'game'), req.user.id), res);
}));

gamesRouter.post('/:id/checkout', ah(async (req, res) => {
  const gameId = id(req.params.id, 'game');
  await gameFor(gameId, req.user.id);
  const result = await tx((c) => checkout(c, gameId, req.user.id));
  const game = await fullGame(gameId, req.user.id);
  if (result.status === 'full') {
    return res.status(409).json({ error: 'Every copy is checked out right now. Join the waitlist to get the next one.', canWait: true, game });
  }
  res.status(result.status === 'loaned' ? 201 : 200).json({ status: result.status, game });
}));

gamesRouter.post('/:id/waitlist', ah(async (req, res) => {
  const gameId = id(req.params.id, 'game');
  await gameFor(gameId, req.user.id);
  const status = await tx(async (c) => {
    await settleGame(c, gameId);
    if (await openLoan(c, gameId, req.user.id)) throw new HttpError(409, 'You already have a copy checked out.');
    const { rows: [game] } = await c.query('SELECT copies FROM games WHERE id = $1', [gameId]);
    const { rows: [{ n }] } = await c.query('SELECT count(*)::int AS n FROM loans WHERE game_id = $1 AND returned_at IS NULL', [gameId]);
    if (n < game.copies) throw new HttpError(409, 'A copy is free. Check it out instead.');
    await c.query('INSERT INTO waitlist (game_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [gameId, req.user.id]);
    return 'waiting';
  });
  res.status(201).json({ status, game: await fullGame(gameId, req.user.id) });
}));

gamesRouter.delete('/:id/waitlist', ah(async (req, res) => {
  const gameId = id(req.params.id, 'game');
  await gameFor(gameId, req.user.id);
  await query('DELETE FROM waitlist WHERE game_id = $1 AND user_id = $2', [gameId, req.user.id]);
  res.json({ game: await fullGame(gameId, req.user.id) });
}));

// ---------------------------------------------------------------- play on one of your computers
gamesRouter.post('/:id/play', ah(async (req, res) => {
  const gameId = id(req.params.id, 'game');
  const deviceId = id(req.body?.deviceId, 'device');
  await gameFor(gameId, req.user.id);
  const out = await tx(async (c) => {
    const { rows: [device] } = await c.query('SELECT id, name FROM devices WHERE id = $1 AND user_id = $2', [deviceId, req.user.id]);
    if (!device) throw new HttpError(404, 'No such device. Add the computer on the Devices page first.');
    const co = await checkout(c, gameId, req.user.id);
    if (co.status === 'full') return { full: true };
    await endPlay(c, req.user.id, gameId);           // one session per game at a time
    const { rows: [lr] } = await c.query(
      "INSERT INTO launch_requests (game_id, device_id, user_id) VALUES ($1, $2, $3) RETURNING id, status, created_at",
      [gameId, deviceId, req.user.id]);
    await c.query(
      'INSERT INTO play_sessions (user_id, game_id, device_id, launch_request_id) VALUES ($1, $2, $3, $4)',
      [req.user.id, gameId, deviceId, lr.id]);
    return { request: { id: lr.id, status: lr.status, createdAt: lr.created_at, device: device.name } };
  });
  const game = await fullGame(gameId, req.user.id);
  if (out.full) {
    return res.status(409).json({ error: 'Every copy is checked out right now. Join the waitlist to get the next one.', canWait: true, game });
  }
  res.status(201).json({ ...out, game });
}));

// "I'm done": return the copy and stop the clock. Mounted at /api/loans/:id/return.
export const loansRouter = Router();
loansRouter.use(requireAuth);
loansRouter.post('/:id/return', ah(async (req, res) => {
  const loanId = id(req.params.id, 'loan');
  const gameId = await tx(async (c) => {
    const { rows: [loan] } = await c.query(
      'SELECT id, game_id FROM loans WHERE id = $1 AND user_id = $2 AND returned_at IS NULL', [loanId, req.user.id]);
    if (!loan) throw new HttpError(404, 'No open loan with that id.');
    await c.query('SELECT 1 FROM games WHERE id = $1 FOR UPDATE', [loan.game_id]);
    await c.query('UPDATE loans SET returned_at = now() WHERE id = $1', [loanId]);
    await endPlay(c, req.user.id, loan.game_id);
    await settleGame(c, loan.game_id);               // the next person on the waitlist gets this copy
    return loan.game_id;
  });
  res.json({ game: await fullGame(gameId, req.user.id) });
}));
