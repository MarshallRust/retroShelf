import { Router } from 'express';
import { query, tx } from '../db.js';
import {
  attachUser, burnTime, checkPassword, cleanEmail, cleanPassword, cleanUsername,
  clearCookie, hashPassword, hashToken, publicUser, requireAuth, startSession, COOKIE,
} from '../auth.js';
import { HttpError, ah, makeLimiter } from '../util.js';
import { config } from '../config.js';
import { claimEmailInvites } from '../welcome.js';

export const authRouter = Router();
const failures = makeLimiter(10, 10 * 60 * 1000);   // wrong passwords per address+name
const signups = makeLimiter(config.signupsPerHour, 60 * 60 * 1000);    // new accounts per address per hour

authRouter.post('/signup', ah(async (req, res) => {
  if (signups.blocked(req.ip)) throw new HttpError(429, 'Too many new accounts from this address. Try again later.');
  const username = cleanUsername(req.body?.username);
  const email = cleanEmail(req.body?.email);
  const password = cleanPassword(req.body?.password);
  const passwordHash = await hashPassword(password);
  let user;
  try {
    ({ rows: [user] } = await query(
      'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING *',
      [username, email, passwordHash],
    ));
  } catch (err) {
    if (err.code === '23505') {
      const what = String(err.constraint).includes('email') ? 'That email is already used by another account.' : 'That username is taken.';
      throw new HttpError(409, what);
    }
    throw err;
  }
  signups.hit(req.ip);
  await claimEmailInvites(user.id, user.email);   // invites someone sent to this email before the account existed
  await startSession(req, res, user.id);
  res.status(201).json({ user: publicUser(user) });
}));

authRouter.post('/login', ah(async (req, res) => {
  const who = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const key = `${req.ip}|${who}`;
  if (failures.blocked(key)) throw new HttpError(429, 'Too many wrong passwords. Wait ten minutes and try again.');
  const { rows: [user] } = who
    ? await query('SELECT * FROM users WHERE username = $1 OR email = $1', [who])
    : { rows: [] };
  const ok = user ? await checkPassword(req.body?.password, user.password_hash) : (await burnTime(), false);
  if (!ok) {
    failures.hit(key);
    throw new HttpError(401, 'Wrong username or password.');
  }
  failures.clear(key);
  await startSession(req, res, user.id);
  res.json({ user: publicUser(user) });
}));

authRouter.post('/logout', ah(async (req, res) => {
  if (req.sessionId) await query('DELETE FROM auth_sessions WHERE id = $1', [req.sessionId]);
  clearCookie(req, res);
  res.json({ ok: true });
}));

authRouter.get('/me', ah(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const { rows: [{ n }] } = await query(
    "SELECT count(*)::int AS n FROM memberships WHERE user_id = $1 AND status = 'invited'", [req.user.id]);
  res.json({ user: publicUser(req.user), pendingInvites: n });
}));

// ---------------------------------------------------------------- account management (like plex.tv's account page)
export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.patch('/', ah(async (req, res) => {
  const changes = {};
  if (req.body?.username !== undefined) changes.username = cleanUsername(req.body.username);
  if (req.body?.email !== undefined) {
    changes.email = cleanEmail(req.body.email);
    const { rows: [u] } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (changes.email !== req.user.email && !(await checkPassword(req.body.currentPassword, u.password_hash))) {
      throw new HttpError(403, 'Enter your current password to change your email.');
    }
  }
  const cols = Object.keys(changes);
  if (!cols.length) throw new HttpError(400, 'Nothing to change.');
  try {
    const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ');
    const { rows: [user] } = await query(`UPDATE users SET ${sets} WHERE id = $1 RETURNING *`, [req.user.id, ...cols.map((c) => changes[c])]);
    if (changes.email && changes.email !== req.user.email) await claimEmailInvites(user.id, user.email);
    res.json({ user: publicUser(user) });
  } catch (err) {
    if (err.code === '23505') {
      throw new HttpError(409, String(err.constraint).includes('email') ? 'That email is already used by another account.' : 'That username is taken.');
    }
    throw err;
  }
}));

accountRouter.post('/password', ah(async (req, res) => {
  const { rows: [u] } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const key = `pw|${req.user.id}`;
  if (failures.blocked(key)) throw new HttpError(429, 'Too many wrong passwords. Try again in ten minutes.');
  if (!(await checkPassword(req.body?.currentPassword, u.password_hash))) {
    failures.hit(key);
    throw new HttpError(403, 'Your current password is wrong.');
  }
  const next = cleanPassword(req.body?.newPassword);
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, await hashPassword(next)]);
  // Changing a password signs out every other browser, like Plex does.
  await query('DELETE FROM auth_sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.sessionId]);
  res.json({ ok: true });
}));

accountRouter.get('/sessions', ah(async (req, res) => {
  const { rows } = await query(
    'SELECT id, user_agent, ip, created_at, last_seen_at FROM auth_sessions WHERE user_id = $1 ORDER BY last_seen_at DESC', [req.user.id]);
  res.json({
    sessions: rows.map((s) => ({
      id: s.id.slice(0, 16),               // enough to pick one; the full hash never leaves the server
      current: s.id === req.sessionId,
      userAgent: s.user_agent, ip: s.ip, createdAt: s.created_at, lastSeenAt: s.last_seen_at,
    })),
  });
}));

accountRouter.post('/sessions/sign-out-others', ah(async (req, res) => {
  const { rowCount } = await query('DELETE FROM auth_sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.sessionId]);
  res.json({ signedOut: rowCount });
}));

accountRouter.delete('/sessions/:id', ah(async (req, res) => {
  const prefix = String(req.params.id);
  if (!/^[a-f0-9]{16}$/.test(prefix)) throw new HttpError(404, 'No such session.');
  const { rowCount } = await query(
    'DELETE FROM auth_sessions WHERE user_id = $1 AND left(id, 16) = $2 AND id <> $3', [req.user.id, prefix, req.sessionId]);
  if (!rowCount) throw new HttpError(404, 'No such session (or it is this one: use Sign out).');
  res.json({ ok: true });
}));

accountRouter.delete('/', ah(async (req, res) => {
  const { rows: [u] } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (req.body?.confirm !== req.user.username) throw new HttpError(400, 'Type your username to confirm.');
  if (!(await checkPassword(req.body?.password, u.password_hash))) throw new HttpError(403, 'Your password is wrong.');
  await tx(async (c) => { await c.query('DELETE FROM users WHERE id = $1', [req.user.id]); });
  clearCookie(req, res);
  res.json({ ok: true });
}));

export { COOKIE, hashToken, attachUser };
