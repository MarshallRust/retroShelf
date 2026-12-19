import { Router } from 'express';
import { query, tx } from '../db.js';
import { memberOf, ownerOf } from '../access.js';
import { requireAuth } from '../auth.js';
import { HttpError, ah, id, text } from '../util.js';
import { endPlay, settleGame } from '../loans.js';
import { libraryGamesRouter } from './games.js';
import { cleanEmail } from '../auth.js';
import { joinPath, newInviteToken } from '../welcome.js';

export const librariesRouter = Router();
librariesRouter.use(requireAuth);

const libraryJson = (r) => ({
  id: r.id, name: r.name, description: r.description, role: r.role,
  owner: r.owner_username, createdAt: r.created_at,
  gameCount: r.game_count, memberCount: r.member_count,
  host: r.host_seen_at || r.host_device_id ? {
    online: Boolean(r.host_online), seenAt: r.host_seen_at,
    computer: r.role === 'owner' ? r.host_name : undefined,
    deviceId: r.role === 'owner' ? r.host_device_id : undefined,
  } : null,
});

const LIST_SQL = `
  SELECT l.id, l.name, l.description, l.created_at, m.role, o.username AS owner_username,
         l.host_seen_at, l.host_device_id, (l.host_seen_at > now() - interval '90 seconds') AS host_online, hd.name AS host_name,
         (SELECT count(*)::int FROM games g WHERE g.library_id = l.id) AS game_count,
         (SELECT count(*)::int FROM memberships x WHERE x.library_id = l.id AND x.status = 'accepted') AS member_count
    FROM libraries l
    JOIN memberships m ON m.library_id = l.id AND m.user_id = $1 AND m.status = 'accepted'
    JOIN users o ON o.id = l.owner_id
    LEFT JOIN devices hd ON hd.id = l.host_device_id`;

librariesRouter.get('/', ah(async (req, res) => {
  const { rows } = await query(`${LIST_SQL} ORDER BY (m.role = 'owner') DESC, lower(l.name)`, [req.user.id]);
  res.json({ libraries: rows.map(libraryJson) });
}));

librariesRouter.post('/', ah(async (req, res) => {
  const name = text(req.body?.name, { field: 'Name', required: true, max: 60 });
  const description = text(req.body?.description, { field: 'Description', max: 500 });
  const { rows: [{ n }] } = await query('SELECT count(*)::int AS n FROM libraries WHERE owner_id = $1', [req.user.id]);
  if (n >= 10) throw new HttpError(400, 'You can host up to 10 shelves.');
  const lib = await tx(async (c) => {
    const { rows: [l] } = await c.query(
      'INSERT INTO libraries (owner_id, name, description) VALUES ($1, $2, $3) RETURNING id', [req.user.id, name, description]);
    await c.query(
      "INSERT INTO memberships (library_id, user_id, role, status, responded_at) VALUES ($1, $2, 'owner', 'accepted', now())",
      [l.id, req.user.id]);
    return l;
  });
  const { rows: [row] } = await query(`${LIST_SQL} WHERE l.id = $2`, [req.user.id, lib.id]);
  res.status(201).json({ library: libraryJson(row) });
}));

librariesRouter.get('/:id', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  await memberOf(libId, req.user.id);
  const { rows: [row] } = await query(`${LIST_SQL} WHERE l.id = $2`, [req.user.id, libId]);
  res.json({ library: libraryJson(row) });
}));

librariesRouter.patch('/:id', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  await ownerOf(libId, req.user.id);
  const name = req.body?.name === undefined ? null : text(req.body.name, { field: 'Name', required: true, max: 60 });
  const description = req.body?.description === undefined ? null : text(req.body.description, { field: 'Description', max: 500 });
  await query('UPDATE libraries SET name = COALESCE($2, name), description = COALESCE($3, description) WHERE id = $1',
    [libId, name, description]);
  // Which of your computers hosts this shelf (null = none). The RetroShelf app on it shares its "My shelf" folder.
  if (req.body && 'hostDeviceId' in req.body) {
    const hostId = req.body.hostDeviceId === null ? null : id(req.body.hostDeviceId, 'computer');
    if (hostId) {
      const { rows: [d] } = await query('SELECT id, has_app FROM devices WHERE id = $1 AND user_id = $2', [hostId, req.user.id]);
      if (!d) throw new HttpError(404, 'No such computer.');
      if (!d.has_app) throw new HttpError(400, 'Set up RetroShelf on that computer first (Devices, Add this computer).');
      const { rows: [other] } = await query('SELECT name FROM libraries WHERE host_device_id = $1 AND id <> $2', [hostId, libId]);
      if (other) throw new HttpError(409, `That computer already hosts "${other.name}". Pick another computer, or stop hosting "${other.name}" first.`);
    }
    await query(
      `UPDATE libraries SET host_device_id = $2,
              host_seen_at = CASE WHEN host_device_id IS DISTINCT FROM $2 THEN NULL ELSE host_seen_at END
        WHERE id = $1`, [libId, hostId]);
  }
  const { rows: [row] } = await query(`${LIST_SQL} WHERE l.id = $2`, [req.user.id, libId]);
  res.json({ library: libraryJson(row) });
}));

librariesRouter.delete('/:id', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  await ownerOf(libId, req.user.id);
  if (req.body?.confirm !== 'delete') throw new HttpError(400, 'Send {"confirm":"delete"} to delete a shelf.');
  await query('DELETE FROM libraries WHERE id = $1', [libId]);
  res.json({ ok: true });
}));

// ------------------------------------------------------------------ members and invites
librariesRouter.get('/:id/members', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  const lib = await memberOf(libId, req.user.id);
  const { rows } = await query(
    `SELECT m.user_id, m.role, m.status, m.created_at, m.responded_at, u.username, i.username AS invited_by
       FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN users i ON i.id = m.invited_by
      WHERE m.library_id = $1 AND ($2 OR m.status = 'accepted')
      ORDER BY (m.role = 'owner') DESC, m.status, lower(u.username)`,
    [libId, lib.role === 'owner']);
  const { rows: emails } = lib.role === 'owner'
    ? await query(
      `SELECT e.id, e.email, e.token, e.created_at, i.username AS invited_by FROM email_invites e
         LEFT JOIN users i ON i.id = e.invited_by WHERE e.library_id = $1 AND e.claimed_by IS NULL ORDER BY e.created_at`, [libId])
    : { rows: [] };
  res.json({
    members: rows.map((m) => ({
      userId: m.user_id, username: m.username, role: m.role, status: m.status,
      invitedBy: m.invited_by, since: m.responded_at || m.created_at,
    })),
    emailInvites: emails.map((e) => ({ id: e.id, email: e.email, link: joinPath(e.token), invitedBy: e.invited_by, createdAt: e.created_at })),
  });
}));

librariesRouter.delete('/:id/email-invites/:inviteId', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  await ownerOf(libId, req.user.id);
  const { rowCount } = await query(
    'DELETE FROM email_invites WHERE id = $1 AND library_id = $2 AND claimed_by IS NULL', [id(req.params.inviteId, 'invite'), libId]);
  if (!rowCount) throw new HttpError(404, 'No such invite.');
  res.json({ ok: true });
}));

librariesRouter.post('/:id/invites', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  await ownerOf(libId, req.user.id);
  const who = text(req.body?.username, { field: 'Username', required: true, max: 120 }).toLowerCase();
  const { rows: [target] } = await query('SELECT id, username FROM users WHERE username = $1 OR email = $1', [who]);
  if (target && target.id === req.user.id) throw new HttpError(400, 'You already own this shelf.');
  const { rows: [{ n }] } = await query(
    `SELECT (SELECT count(*) FROM memberships WHERE library_id = $1)
          + (SELECT count(*) FROM email_invites WHERE library_id = $1 AND claimed_by IS NULL) AS n`, [libId]);
  if (Number(n) >= 100) throw new HttpError(400, 'A shelf can have up to 100 people and invites.');
  if (!target) {
    // No account yet. Like Plex: invite the email, and the invite waits for an account with that email.
    if (!who.includes('@')) throw new HttpError(404, 'No account has that username. To invite someone who has no account yet, type their email address instead.');
    const email = cleanEmail(who);
    const { rows: [inv] } = await query(
      `INSERT INTO email_invites (library_id, email, token, invited_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (library_id, email) DO UPDATE SET
         token = CASE WHEN email_invites.claimed_by IS NULL THEN email_invites.token ELSE EXCLUDED.token END,
         invited_by = EXCLUDED.invited_by, claimed_by = NULL, claimed_at = NULL
       RETURNING token, (xmax <> 0) AS existed`,
      [libId, email, newInviteToken(), req.user.id]);
    return res.status(inv.existed ? 200 : 201).json({ invited: email, pending: true, link: joinPath(inv.token) });
  }
  try {
    await query(
      "INSERT INTO memberships (library_id, user_id, role, status, invited_by) VALUES ($1, $2, 'member', 'invited', $3)",
      [libId, target.id, req.user.id]);
  } catch (err) {
    if (err.code === '23505') {
      const { rows: [m] } = await query('SELECT status FROM memberships WHERE library_id = $1 AND user_id = $2', [libId, target.id]);
      throw new HttpError(409, m?.status === 'accepted' ? `${target.username} is already in this shelf.` : `${target.username} already has an invite.`);
    }
    throw err;
  }
  res.status(201).json({ invited: target.username });
}));

librariesRouter.delete('/:id/members/:userId', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  const userId = id(req.params.userId, 'member');
  const lib = await memberOf(libId, req.user.id);
  const leaving = userId === req.user.id;
  if (!leaving && lib.role !== 'owner') throw new HttpError(403, 'Only the shelf owner can remove people.');
  if (userId === lib.owner_id) throw new HttpError(400, 'The owner cannot leave. Delete the shelf instead.');
  await tx(async (c) => {
    const { rowCount } = await c.query('DELETE FROM memberships WHERE library_id = $1 AND user_id = $2', [libId, userId]);
    if (!rowCount) throw new HttpError(404, 'That person is not in this shelf.');
    // Take back anything they were holding or waiting for.
    const { rows: games } = await c.query('SELECT id FROM games WHERE library_id = $1 ORDER BY id', [libId]);
    for (const g of games) {
      await c.query('SELECT 1 FROM games WHERE id = $1 FOR UPDATE', [g.id]);
      await c.query('DELETE FROM waitlist WHERE game_id = $1 AND user_id = $2', [g.id, userId]);
      await c.query('UPDATE loans SET returned_at = now() WHERE game_id = $1 AND user_id = $2 AND returned_at IS NULL', [g.id, userId]);
      await endPlay(c, userId, g.id);
      await settleGame(c, g.id);
    }
  });
  res.json({ ok: true });
}));

// ------------------------------------------------------------------ owner dashboard
librariesRouter.get('/:id/stats', ah(async (req, res) => {
  const libId = id(req.params.id, 'shelf');
  await ownerOf(libId, req.user.id);
  const [playing, mostPlayed, loans, counts, waiting, invitees] = await Promise.all([
    query(
      `SELECT ps.id, u.username, g.id AS game_id, g.title, d.name AS device, ps.started_at
         FROM play_sessions ps JOIN games g ON g.id = ps.game_id JOIN users u ON u.id = ps.user_id
         LEFT JOIN devices d ON d.id = ps.device_id
        WHERE g.library_id = $1 AND ps.ended_at IS NULL ORDER BY ps.started_at DESC`, [libId]),
    query(
      `SELECT g.id AS game_id, g.title, c.slug AS console_slug,
              coalesce(sum(ps.seconds), 0)::int AS seconds,
              count(ps.id)::int AS sessions,
              count(DISTINCT ps.user_id)::int AS players
         FROM games g JOIN consoles c ON c.id = g.console_id LEFT JOIN play_sessions ps ON ps.game_id = g.id
        WHERE g.library_id = $1
        GROUP BY g.id, c.slug ORDER BY seconds DESC, sessions DESC, lower(g.title) LIMIT 10`, [libId]),
    query(
      `SELECT l.id, u.username, g.title, l.started_at, l.due_at
         FROM loans l JOIN games g ON g.id = l.game_id JOIN users u ON u.id = l.user_id
        WHERE g.library_id = $1 AND l.returned_at IS NULL AND l.due_at > now() ORDER BY l.started_at DESC`, [libId]),
    query(
      `SELECT (SELECT count(*)::int FROM memberships WHERE library_id = $1 AND status = 'accepted') AS members,
              (SELECT count(*)::int FROM memberships WHERE library_id = $1 AND status = 'invited') AS pending_invites,
              (SELECT count(*)::int FROM games WHERE library_id = $1) AS games`, [libId]),
    query(
      `SELECT g.id AS game_id, g.title, count(w.id)::int AS waiting
         FROM games g JOIN waitlist w ON w.game_id = g.id WHERE g.library_id = $1
        GROUP BY g.id ORDER BY waiting DESC, lower(g.title)`, [libId]),
    query(
      `SELECT u.username, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.library_id = $1 AND m.status = 'invited' ORDER BY m.created_at DESC`, [libId]),
  ]);
  res.json({
    ...counts.rows[0],
    playingNow: playing.rows.map((r) => ({ id: r.id, username: r.username, gameId: r.game_id, title: r.title, device: r.device, startedAt: r.started_at })),
    mostPlayed: mostPlayed.rows.map((r) => ({ gameId: r.game_id, title: r.title, console: r.console_slug, seconds: r.seconds, sessions: r.sessions, players: r.players })),
    loansOut: loans.rows.map((r) => ({ id: r.id, username: r.username, title: r.title, startedAt: r.started_at, dueAt: r.due_at })),
    pendingInvites: invitees.rows.map((r) => ({ username: r.username, invitedAt: r.created_at })),
    waitlists: waiting.rows.map((r) => ({ gameId: r.game_id, title: r.title, waiting: r.waiting })),
  });
}));

librariesRouter.use('/:id/games', libraryGamesRouter);

// ------------------------------------------------------------------ invites for the signed-in user
export const invitesRouter = Router();
invitesRouter.use(requireAuth);

invitesRouter.get('/', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT m.id, m.created_at, l.id AS library_id, l.name, l.description, o.username AS owner, i.username AS invited_by,
            (SELECT count(*)::int FROM games g WHERE g.library_id = l.id) AS game_count
       FROM memberships m JOIN libraries l ON l.id = m.library_id JOIN users o ON o.id = l.owner_id
       LEFT JOIN users i ON i.id = m.invited_by
      WHERE m.user_id = $1 AND m.status = 'invited' ORDER BY m.created_at DESC`, [req.user.id]);
  res.json({
    invites: rows.map((r) => ({
      id: r.id, libraryId: r.library_id, name: r.name, description: r.description,
      owner: r.owner, invitedBy: r.invited_by, gameCount: r.game_count, createdAt: r.created_at,
    })),
  });
}));

invitesRouter.patch('/:id', ah(async (req, res) => {
  const invId = id(req.params.id, 'invite');
  const action = req.body?.action;
  if (action !== 'accept' && action !== 'decline') throw new HttpError(400, 'action must be "accept" or "decline".');
  const { rows: [m] } = await query(
    "SELECT id, library_id FROM memberships WHERE id = $1 AND user_id = $2 AND status = 'invited'", [invId, req.user.id]);
  if (!m) throw new HttpError(404, 'No such invite.');
  if (action === 'accept') {
    await query("UPDATE memberships SET status = 'accepted', responded_at = now() WHERE id = $1", [invId]);
    return res.json({ ok: true, libraryId: m.library_id });
  }
  await query('DELETE FROM memberships WHERE id = $1', [invId]);   // declining clears the row so the owner can ask again later
  res.json({ ok: true });
}));
