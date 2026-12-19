// The relay: members download through the web server while the host's computer is online.
// Nothing is stored. A download is a job. The host's agent long-polls for jobs, then sends the
// file in chunks of at most CHUNK_MAX bytes (Cloudflare caps one request body at 100 MB),
// and the server pipes each chunk straight into the member's response.
import crypto from 'node:crypto';

export const CHUNK_MAX = 32 * 1024 * 1024;
export const ONLINE_SECONDS = 90;
const POLL_MS = 25000;
const START_MS = 20000;        // the host must start sending within this long
const STALL_MS = 60000;        // and may not go quiet for longer than this
const MAX_PER_SHELF = 3;

const shelves = new Map();     // shelfId -> { waiter, queue }
const transfers = new Map();   // transferId -> transfer

const shelf = (id) => {
  if (!shelves.has(id)) shelves.set(id, { waiter: null, queue: [] });
  return shelves.get(id);
};

export const activeCount = (shelfId) => [...transfers.values()].filter((t) => t.shelfId === shelfId).length;

/** Called by the member's download request. Resolves once the host has started sending. */
export function startTransfer({ shelfId, gameId, console: slug, fileName, size, res }) {
  if (activeCount(shelfId) >= MAX_PER_SHELF) return { error: 'This shelf is already sending games to other people. Try again in a minute.' };
  const t = {
    id: crypto.randomBytes(12).toString('hex'), shelfId, gameId, console: slug, fileName, size, res,
    state: 'waiting', next: 0, bytes: 0, timer: null,
  };
  transfers.set(t.id, t);
  t.timer = setTimeout(() => fail(t, 504, "The host's computer did not answer."), START_MS);
  res.on('close', () => end(t));
  const s = shelf(shelfId);
  const job = { transferId: t.id, gameId, console: slug, fileName, size };
  if (s.waiter) { const w = s.waiter; s.waiter = null; clearTimeout(w.timer); w.res.json({ job }); }
  else s.queue.push(job);
  return { transfer: t };
}

function end(t) {
  if (!transfers.has(t.id)) return;
  clearTimeout(t.timer);
  transfers.delete(t.id);
  const s = shelves.get(t.shelfId);
  if (s) s.queue = s.queue.filter((j) => j.transferId !== t.id);
}

export function fail(t, status, message) {
  if (!transfers.has(t.id)) return;
  if (!t.res.headersSent) t.res.status(status).json({ error: message });
  else t.res.destroy();
  end(t);
}

/** The agent asks for the next job. Holds the request open for up to POLL_MS. */
export function poll(shelfId, res) {
  const s = shelf(shelfId);
  if (s.queue.length) return res.json({ job: s.queue.shift() });
  if (s.waiter) { clearTimeout(s.waiter.timer); s.waiter.res.status(204).end(); }
  const w = { res, timer: setTimeout(() => { if (s.waiter === w) s.waiter = null; res.status(204).end(); }, POLL_MS) };
  s.waiter = w;
  res.on('close', () => { clearTimeout(w.timer); if (s.waiter === w) s.waiter = null; });
}

export const getTransfer = (transferId) => transfers.get(transferId) || null;

/** One chunk from the agent. Chunks must arrive in order. */
export function receiveChunk(t, n, req, res, next) {
  if (n !== t.next) return res.status(409).json({ error: 'Chunks must be sent in order.' });
  const len = Number(req.headers['content-length']);
  if (!Number.isInteger(len) || len < 1 || len > CHUNK_MAX) return res.status(400).json({ error: 'A chunk is 1 byte to 32 MB.' });
  if (t.bytes + len > t.size) return res.status(400).json({ error: 'More data than the file size.' });
  t.next += 1;
  clearTimeout(t.timer);
  if (t.state === 'waiting') {
    t.state = 'sending';
    t.res.status(200);
    t.res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(t.size),
      'Content-Disposition': `attachment; filename="${t.fileName.replace(/[^A-Za-z0-9._ +(),-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(t.fileName)}`,
      'Cache-Control': 'no-store',
    });
  }
  t.timer = setTimeout(() => fail(t, 504, 'The host stopped sending.'), STALL_MS);
  req.on('data', (b) => { t.bytes += b.length; });
  req.pipe(t.res, { end: false });
  req.on('end', () => { clearTimeout(t.timer); t.timer = setTimeout(() => fail(t, 504, 'The host stopped sending.'), STALL_MS); res.json({ ok: true, received: t.bytes }); });
  req.on('error', () => fail(t, 502, 'The host connection broke.'));
  t.res.on('close', () => req.destroy());
}

export function finish(t, res) {
  if (t.state !== 'sending' || t.bytes !== t.size) {
    fail(t, 502, 'The host did not send the whole file.');
    return res.status(409).json({ error: 'Sent bytes do not match the file size.' });
  }
  t.res.end();
  end(t);
  res.json({ ok: true });
}
