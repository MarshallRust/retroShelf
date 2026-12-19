import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { query } from './db.js';
import { HttpError } from './util.js';

export const COOKIE = 'rs_sid';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const hashToken = sha256;

export const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,23}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// A real bcrypt hash of nothing in particular, so unknown usernames cost the same time as wrong passwords.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export function cleanUsername(value) {
  const u = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!USERNAME_RE.test(u)) {
    throw new HttpError(400, 'Usernames are 3 to 24 characters: letters, numbers, dots, dashes and underscores.');
  }
  return u;
}

export function cleanEmail(value) {
  const e = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!e) return null;
  if (e.length > 120 || !EMAIL_RE.test(e)) throw new HttpError(400, 'That email address does not look right.');
  return e;
}

export function cleanPassword(value) {
  if (typeof value !== 'string' || value.length < 8) throw new HttpError(400, 'Passwords need at least 8 characters.');
  if (value.length > 200) throw new HttpError(400, 'That password is too long.');
  return value;
}

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compare(typeof pw === 'string' ? pw : '', hash || DUMMY_HASH);
export const burnTime = () => bcrypt.compare('x', DUMMY_HASH);

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export async function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const id = sha256(token);
  await query(
    'INSERT INTO auth_sessions (id, user_id, user_agent, ip) VALUES ($1, $2, $3, $4)',
    [id, userId, String(req.headers['user-agent'] || '').slice(0, 300), req.ip],
  );
  res.cookie(COOKIE, token, cookieOptions(req));
  return id;
}

function cookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    path: '/',
    maxAge: config.sessionDays * 24 * 3600 * 1000,
  };
}

export function clearCookie(req, res) {
  res.clearCookie(COOKIE, { ...cookieOptions(req), maxAge: undefined });
}

/** Reads the cookie and sets req.user / req.sessionId. Never rejects: routes decide with requireAuth. */
export async function attachUser(req, res, next) {
  try {
    const token = readCookie(req, COOKIE);
    if (token) {
      const id = sha256(token);
      const { rows } = await query(
        `SELECT u.id, u.username, u.email, u.created_at, u.welcome_done, s.last_seen_at
           FROM auth_sessions s JOIN users u ON u.id = s.user_id
          WHERE s.id = $1 AND s.last_seen_at > now() - make_interval(days => $2)`,
        [id, config.sessionDays],
      );
      if (rows[0]) {
        req.user = rows[0];
        req.sessionId = id;
        if (Date.now() - new Date(rows[0].last_seen_at).getTime() > 5 * 60 * 1000) {
          query('UPDATE auth_sessions SET last_seen_at = now() WHERE id = $1', [id]).catch(() => {});
        }
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Sign in to continue.'));
  next();
}

export const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email, createdAt: u.created_at, welcomeDone: !!u.welcome_done });
