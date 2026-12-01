/**
 * The Express app: middleware and routes, with no server or background work, so it can run both as
 * a long-lived server (server.js: npm start, Docker) and as a Vercel Function (api/index.mjs).
 * Storage connects lazily on the first request and is reused afterwards.
 */
import './env.js';
import express from 'express';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import { initializeCache, isCacheShared } from './cache/recapCache.js';
import recapRouter from './routes/recaps.js';
import showsRouter from './routes/shows.js';
import authRouter, { sessionMiddleware } from './routes/auth.js';
import ttsRouter from './routes/tts.js';
import progressRouter from './routes/progress.js';
import sharePreviewRouter from './routes/sharePreview.js';
import { initializeDatabase, isDatabaseReady } from './database/postgres.js';

let storage = null;
/** Connects Redis and PostgreSQL once per process (both degrade gracefully and never throw). */
export function ensureStorage() {
  storage ??= Promise.all([initializeCache(), initializeDatabase()]).catch((error) => {
    storage = null;
    console.error('Storage setup failed:', error.message);
  });
  return storage;
}

const app = express();
app.use((_req, _res, next) => { ensureStorage().finally(next); });
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);

const allowedOrigins = process.env.CORS_ORIGIN?.split(',').map((origin) => origin.trim());
app.use(cors({ origin: allowedOrigins?.length ? allowedOrigins : false }));
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('x-request-id', req.requestId);
  const startedAt = Date.now();
  res.on('finish', () => console.info(JSON.stringify({
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    status: res.statusCode,
    durationMs: Date.now() - startedAt,
  })));
  next();
});

// Defense in depth on top of SameSite cookies: state-changing requests must
// come from the app's own origin.
const trustedOrigins = new Set([process.env.FRONTEND_URL, ...(allowedOrigins ?? [])].filter(Boolean).map((origin) => origin.replace(/\/$/, '')));
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next();
  const sameHost = (() => { try { return new URL(origin).host === req.get('host'); } catch { return false; } })();
  if (sameHost || trustedOrigins.has(origin)) return next();
  return res.status(403).json({ error: 'Request origin not allowed.' });
});

app.get('/health', (_req, res) => {
  const status = isDatabaseReady() ? 200 : 503;
  return res.status(status).json({ status: status === 200 ? 'ok' : 'degraded', database: isDatabaseReady(), sharedCache: isCacheShared() });
});
app.use('/api', (_req, res, next) => { res.setHeader('x-content-type-options', 'nosniff'); next(); });
// Personal data: browsers and proxies shouldn't keep copies (routes can still opt in, e.g. shared recaps).
app.use(['/api/auth', '/api/recaps', '/api/progress'], (_req, res, next) => { res.setHeader('cache-control', 'no-store'); next(); });
app.use('/api', sessionMiddleware);
app.use('/api/auth', authRouter);
app.use('/api/recaps', recapRouter);
app.use('/api/shows', showsRouter);
app.use('/api/tts', ttsRouter);
app.use('/api/progress', progressRouter);
app.use(sharePreviewRouter); // /r/:id shared recap pages with link previews

// Unknown API routes get a JSON 404 (page routes are handled by the frontend).
app.use('/api', (_req, res) => res.status(404).json({ error: 'That API endpoint does not exist.' }));

app.use((err, req, res, _next) => {
  if (res.headersSent) return undefined;
  // Bad request bodies from express.json(): say so plainly instead of leaking parser messages.
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body isn’t valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' });
  if (err.code !== 'MISSING_TMDB_API_KEY') console.error(`Request failed (${req.method} ${req.path}):`, err.message);
  const status = err.status || (err.response ? 502 : 500);
  // 4xx messages and errors marked `expose` were written for users; anything else stays generic.
  const message = err.code === 'MISSING_TMDB_API_KEY'
    ? 'Show information is temporarily unavailable. Please try again later.'
    : status < 500 || err.expose ? err.message : 'Something went wrong on our side. Please try again in a moment.';
  res.status(status).json({ error: message });
});

export default app;
