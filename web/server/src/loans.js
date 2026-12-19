import { config } from './config.js';

/**
 * Lock the game row, close expired loans, and hand free copies to whoever is first on the
 * waitlist. Every checkout, return and play goes through here inside a transaction, so two
 * people asking for the last copy at once are served one after the other.
 */
export async function settleGame(c, gameId) {
  const { rows: [game] } = await c.query('SELECT id, copies FROM games WHERE id = $1 FOR UPDATE', [gameId]);
  if (!game) return null;
  await c.query(
    'UPDATE loans SET returned_at = due_at WHERE game_id = $1 AND returned_at IS NULL AND due_at <= now()', [gameId]);
  const { rows: [{ n }] } = await c.query(
    'SELECT count(*)::int AS n FROM loans WHERE game_id = $1 AND returned_at IS NULL', [gameId]);
  let free = game.copies - n;
  while (free > 0) {
    const { rows: [next] } = await c.query(
      'DELETE FROM waitlist WHERE id = (SELECT id FROM waitlist WHERE game_id = $1 ORDER BY id LIMIT 1) RETURNING user_id', [gameId]);
    if (!next) break;
    await c.query(
      `INSERT INTO loans (game_id, user_id, due_at) VALUES ($1, $2, now() + make_interval(hours => $3))
       ON CONFLICT DO NOTHING`, [gameId, next.user_id, config.loanHours]);
    free--;
  }
  return game;
}

export async function openLoan(c, gameId, userId) {
  const { rows: [loan] } = await c.query(
    'SELECT * FROM loans WHERE game_id = $1 AND user_id = $2 AND returned_at IS NULL', [gameId, userId]);
  return loan || null;
}

/** Returns { status: 'loaned' | 'already' | 'full', loan? }. Call inside tx(). */
export async function checkout(c, gameId, userId) {
  const game = await settleGame(c, gameId);
  if (!game) return { status: 'missing' };
  const existing = await openLoan(c, gameId, userId);
  if (existing) return { status: 'already', loan: existing };
  const { rows: [{ n }] } = await c.query(
    'SELECT count(*)::int AS n FROM loans WHERE game_id = $1 AND returned_at IS NULL', [gameId]);
  if (n >= game.copies) return { status: 'full' };
  const { rows: [loan] } = await c.query(
    `INSERT INTO loans (game_id, user_id, due_at) VALUES ($1, $2, now() + make_interval(hours => $3)) RETURNING *`,
    [gameId, userId, config.loanHours]);
  await c.query('DELETE FROM waitlist WHERE game_id = $1 AND user_id = $2', [gameId, userId]);
  return { status: 'loaned', loan };
}

/** Close the user's open play sessions for a game, and any launch requests still waiting. */
export async function endPlay(c, userId, gameId) {
  await c.query(
    `UPDATE play_sessions
        SET ended_at = now(),
            seconds = LEAST(EXTRACT(EPOCH FROM now() - started_at)::int, $3 * 3600)
      WHERE user_id = $1 AND game_id = $2 AND ended_at IS NULL`,
    [userId, gameId, config.maxSessionHours]);
  await c.query(
    `UPDATE launch_requests SET status = CASE WHEN status = 'started' THEN 'done' ELSE 'cancelled' END, updated_at = now()
      WHERE user_id = $1 AND game_id = $2 AND status IN ('pending', 'downloading', 'started')`, [userId, gameId]);
}

/** Housekeeping, safe to run any time: free expired loans (and promote waiters), close abandoned sessions. */
export async function sweep(pool) {
  const { rows } = await pool.query(
    `SELECT DISTINCT g.id FROM games g
      WHERE EXISTS (SELECT 1 FROM loans l WHERE l.game_id = g.id AND l.returned_at IS NULL AND l.due_at <= now())
         OR (EXISTS (SELECT 1 FROM waitlist w WHERE w.game_id = g.id)
             AND (SELECT count(*) FROM loans l WHERE l.game_id = g.id AND l.returned_at IS NULL) < g.copies)`);
  for (const { id } of rows) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await settleGame(c, id);
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      console.error('sweep failed for game', id, err.message);
    } finally {
      c.release();
    }
  }
  // A session nobody closed counts as zero seconds rather than guessing.
  await pool.query(
    `UPDATE play_sessions SET ended_at = now(), seconds = 0
      WHERE ended_at IS NULL AND started_at < now() - make_interval(hours => $1)`, [config.maxSessionHours]);
}
