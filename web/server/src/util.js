export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Wrap an async route so thrown errors reach the error handler. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function text(value, { field, min = 0, max = 200, required = false } = {}) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (required && v.length < Math.max(min, 1)) throw new HttpError(400, `${field} is required.`);
  if (v.length > max) throw new HttpError(400, `${field} must be ${max} characters or fewer.`);
  if (v && v.length < min) throw new HttpError(400, `${field} must be at least ${min} characters.`);
  return v;
}

export function int(value, { field, min, max, required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `${field} is required.`);
    return null;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${field} must be a whole number from ${min} to ${max}.`);
  }
  return n;
}

export function id(value, what = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new HttpError(404, `No such ${what}.`);
  return n;
}

/** Tiny in-memory limiter: `limit` hits per `windowMs` for a key. */
export function makeLimiter(limit, windowMs) {
  const hits = new Map();
  return {
    blocked(key) {
      const now = Date.now();
      const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
      hits.set(key, list);
      return list.length >= limit;
    },
    hit(key) {
      const list = hits.get(key) || [];
      list.push(Date.now());
      hits.set(key, list);
    },
    clear(key) { hits.delete(key); },
  };
}
