import crypto from 'node:crypto';
import { Router } from 'express';
import { query, tx } from './db.js';
import { requireAuth } from './auth.js';
import { HttpError, ah } from './util.js';
import { config } from './config.js';

export const newInviteToken = () => crypto.randomBytes(18).toString('base64url');
// Full address when PUBLIC_URL is set (so a link made from localhost still works for others), else a path.
export const joinPath = (token) => `${config.publicUrl}/join/${token}`;

/**
 * Turn one email invite into a normal invite for `userId`. Runs inside a transaction.
 * Returns the membership row, or null when the user already owns the shelf.
 */
async function claim(c, inv, userId) {
  await c.query('UPDATE email_invites SET claimed_by = $2, claimed_at = now() WHERE id = $1', [inv.id, userId]);
  const { rows: [owner] } = await c.query('SELECT owner_id FROM libraries WHERE id = $1', [inv.library_id]);
  if (!owner || owner.owner_id === userId) return null;
  await c.query(
    `INSERT INTO memberships (library_id, user_id, role, status, invited_by)
     VALUES ($1, $2, 'member', 'invited', $3) ON CONFLICT (library_id, user_id) DO NOTHING`,
    [inv.library_id, userId, inv.invited_by]);
  const { rows: [m] } = await c.query('SELECT id, status FROM memberships WHERE library_id = $1 AND user_id = $2', [inv.library_id, userId]);
  return m;
}

/** After sign-up, or after someone sets their email: every waiting invite to that email becomes theirs. */
export async function claimEmailInvites(userId, email) {
  if (!email) return 0;
  return tx(async (c) => {
    const { rows } = await c.query(
      'SELECT * FROM email_invites WHERE email = $1 AND claimed_by IS NULL ORDER BY id FOR UPDATE', [email]);
    for (const inv of rows) await claim(c, inv, userId);
    return rows.length;
  });
}

// ---------------------------------------------------------------- the welcome a new account sees once
export const welcomeRouter = Router();
welcomeRouter.use(requireAuth);

// What the person has done so far, for the welcome steps and the "Getting started" list on Home.
welcomeRouter.get('/', ah(async (req, res) => {
  const uid = req.user.id;
  const { rows: [r] } = await query(
    `SELECT u.welcome_done,
            (SELECT count(*)::int FROM memberships WHERE user_id = $1 AND role = 'member' AND status = 'accepted') AS shared,
            (SELECT count(*)::int FROM memberships WHERE user_id = $1 AND status = 'invited') AS invites,
            (SELECT count(*)::int FROM libraries WHERE owner_id = $1) AS owned,
            (SELECT count(*)::int FROM loans WHERE user_id = $1) AS loans,
            (SELECT count(*)::int FROM waitlist WHERE user_id = $1) AS waiting,
            (SELECT count(*)::int FROM devices WHERE user_id = $1) AS devices,
            (SELECT count(*)::int FROM play_sessions WHERE user_id = $1) AS plays,
            ((SELECT count(*) FROM memberships m JOIN libraries l ON l.id = m.library_id
               WHERE l.owner_id = $1 AND m.role = 'member')
             + (SELECT count(*) FROM email_invites e JOIN libraries l ON l.id = e.library_id
               WHERE l.owner_id = $1))::int AS invited
       FROM users u WHERE u.id = $1`, [uid]);
  const { rows: shelves } = await query(
    `SELECT l.id, l.name, o.username AS owner FROM memberships m JOIN libraries l ON l.id = m.library_id
       JOIN users o ON o.id = l.owner_id
      WHERE m.user_id = $1 AND m.role = 'member' AND m.status = 'accepted' ORDER BY m.responded_at DESC NULLS LAST, l.id`, [uid]);
  const { rows: [mine] } = await query('SELECT id, name FROM libraries WHERE owner_id = $1 ORDER BY id LIMIT 1', [uid]);
  res.json({
    welcomeDone: !!r.welcome_done,
    sharedShelves: shelves.map((s) => ({ id: s.id, name: s.name, owner: s.owner })),
    myShelf: mine ? { id: mine.id, name: mine.name } : null,
    done: {
      joinedShelf: r.shared > 0,
      checkedOut: r.loans + r.waiting > 0,
      addedComputer: r.devices > 0,
      played: r.plays > 0,
      hostsShelf: r.owned > 0,
      invitedSomeone: r.invited > 0,
    },
    pendingInvites: r.invites,
  });
}));

// Called when the person leaves the welcome. From then on it never opens by itself.
welcomeRouter.post('/done', ah(async (req, res) => {
  await query('UPDATE users SET welcome_done = true, welcomed_at = coalesce(welcomed_at, now()) WHERE id = $1', [req.user.id]);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- invite links (/join/<token>)
export const joinRouter = Router();

async function findInvite(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const { rows: [inv] } = await query(
    `SELECT e.*, l.name, l.description, o.username AS owner, i.username AS invited_by_name,
            (SELECT count(*)::int FROM games g WHERE g.library_id = l.id) AS game_count
       FROM email_invites e JOIN libraries l ON l.id = e.library_id JOIN users o ON o.id = l.owner_id
       LEFT JOIN users i ON i.id = e.invited_by
      WHERE e.token = $1`, [token]);
  return inv || null;
}

const gone = () => new HttpError(404, 'This invite link was cancelled or already used by another account. Ask the person who sent it for a new one.');

// Public: enough to show "marshallrust invited you to Homebrew Shelf" before signing in.
joinRouter.get('/:token', ah(async (req, res) => {
  const inv = await findInvite(req.params.token);
  if (!inv || (inv.claimed_by && inv.claimed_by !== req.user?.id)) throw gone();
  res.json({
    invite: {
      shelf: inv.name, description: inv.description, owner: inv.owner,
      invitedBy: inv.invited_by_name || inv.owner, gameCount: inv.game_count, email: inv.email,
    },
  });
}));

// Signed in: accept or decline. The link works for whoever the owner sent it to, even if they
// signed up with a different email (the most common Plex invite problem).
joinRouter.post('/:token', requireAuth, ah(async (req, res) => {
  const action = req.body?.action;
  if (action !== 'accept' && action !== 'decline') throw new HttpError(400, 'action must be "accept" or "decline".');
  const result = await tx(async (c) => {
    const { rows: [inv] } = await c.query('SELECT * FROM email_invites WHERE token = $1 FOR UPDATE', [String(req.params.token)]);
    if (!inv || (inv.claimed_by && inv.claimed_by !== req.user.id)) throw gone();
    const { rows: [lib] } = await c.query('SELECT owner_id FROM libraries WHERE id = $1', [inv.library_id]);
    if (lib.owner_id === req.user.id) throw new HttpError(400, 'This is your own shelf. Send the link to the person you invited.');
    const m = await claim(c, inv, req.user.id);
    if (action === 'accept') {
      await c.query("UPDATE memberships SET status = 'accepted', responded_at = coalesce(responded_at, now()) WHERE id = $1", [m.id]);
      return { ok: true, libraryId: inv.library_id };
    }
    if (m.status === 'invited') await c.query('DELETE FROM memberships WHERE id = $1', [m.id]);
    await c.query('DELETE FROM email_invites WHERE id = $1', [inv.id]);
    return { ok: true };
  });
  res.json(result);
}));
