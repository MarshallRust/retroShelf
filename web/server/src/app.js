import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './config.js';
import { attachUser } from './auth.js';
import { authRouter, accountRouter } from './routes/auth.js';
import { librariesRouter, invitesRouter } from './routes/libraries.js';
import { gamesRouter, loansRouter } from './routes/games.js';
import { devicesRouter, historyRouter, launchRouter, launcherRouter } from './routes/devices.js';
import { hostRouter } from './routes/host.js';
import { miscRouter } from './routes/misc.js';
import { joinRouter, welcomeRouter } from './welcome.js';

const COVER_DIR = path.join(config.uploadDir, 'covers');

/** Browsers send Origin on every POST/PATCH/DELETE. If it names another site, refuse. */
function sameOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (!origin || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  let host;
  try { host = new URL(origin).host; } catch { host = null; }
  const allowed = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean);
  if (host && allowed.includes(host)) return next();
  res.status(403).json({ error: 'Requests from other sites are not allowed.' });
}

export function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    next();
  });

  app.use('/api', express.json({ limit: '100kb' }), sameOrigin);
  app.use('/api/launcher', launcherRouter);        // device token, not a cookie
  app.use('/api/host', hostRouter);                // the host program: device token, not a cookie
  app.use('/api', attachUser);
  app.use('/api', miscRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/libraries', librariesRouter);
  app.use('/api/invites', invitesRouter);
  app.use('/api/games', gamesRouter);
  app.use('/api/loans', loansRouter);
  app.use('/api/devices', devicesRouter);
  app.use('/api/launch-requests', launchRouter);
  app.use('/api/history', historyRouter);
  app.use('/api/welcome', welcomeRouter);
  app.use('/api/join', joinRouter);
  app.use('/api', (req, res) => res.status(404).json({ error: 'No such endpoint.' }));

  // Cover art uploaded with multer. File names are random, so they cannot be guessed.
  app.get('/covers/:file', (req, res) => {
    if (!/^[a-f0-9]{32}\.(png|jpg|webp|gif)$/.test(req.params.file)) return res.status(404).end();
    res.sendFile(path.join(COVER_DIR, req.params.file), {
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
    }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
  });

  // The built React app: index.html and its assets, nothing else.
  const dist = config.clientDist;
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    app.get('/', (req, res) => res.status(200).type('text/plain').send(
      'RetroShelf API is running. Start the React app with "npm run client-dev" (http://localhost:5173) or build it with "npm run build".'));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(`${req.method} ${req.originalUrl}:`, err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
  });
  return app;
}
