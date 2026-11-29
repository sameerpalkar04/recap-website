import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { cacheDelete, consumeGenerationAllowance, remember } from '../cache/recapCache.js';
import {
  createPasswordUser, deleteUser, findUserByEmail, findUserById, getSessionVersion, isDatabaseReady,
  publicUser, setUserPassword, upsertGoogleUser,
} from '../database/postgres.js';
import { hashPassword, PASSWORD_MAX, PASSWORD_MIN, verifyAgainstDummy, verifyPassword } from '../utils/passwords.js';

const router = Router();
const STATE_COOKIE = 'afterword_oauth_state';
const SESSION_COOKIE = 'afterword_session';
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_PROFILE_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

function configReady() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.AUTH_SESSION_SECRET && process.env.GOOGLE_REDIRECT_URI && process.env.DATABASE_URL);
}

/** Email and password sign-in only needs a strong session secret and the database. */
function emailAuthReady() {
  return Boolean(process.env.DATABASE_URL) && sessionSecretStrong();
}

function sessionSecretStrong() {
  return (process.env.AUTH_SESSION_SECRET || '').length >= 32;
}

function secret() {
  return process.env.AUTH_SESSION_SECRET || '';
}

function sign(value) {
  return createHmac('sha256', secret()).update(value).digest('base64url');
}

function encodeSigned(value) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function decodeSigned(value) {
  if (!value || !secret()) return null;
  const [payload, signature] = value.split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((part) => {
    const index = part.indexOf('=');
    return index < 0 ? ['', ''] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}

function cookieOptions(maxAge) {
  const secure = process.env.AUTH_COOKIE_SECURE === 'true' || (process.env.AUTH_COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production');
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function frontendUrl() {
  return (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
}

function authError(res, message) {
  return res.redirect(`${frontendUrl()}/login?error=${encodeURIComponent(message)}`);
}

function setSession(res, user) {
  const session = encodeSigned({
    sub: user.id,
    email: user.email,
    name: user.name,
    picture: user.picture || '',
    sv: user.sessionVersion ?? 1,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
  });
  res.append('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(session)}; ${cookieOptions(SESSION_SECONDS)}`);
}

function clearSession(res) {
  res.append('Set-Cookie', `${SESSION_COOKIE}=; ${cookieOptions(0)}`);
}

function decodeSession(req) {
  const payload = decodeSigned(cookies(req)[SESSION_COOKIE]);
  if (!payload || payload.exp <= Math.floor(Date.now() / 1000)) return null;
  return payload;
}

const sessionVersionKey = (id) => `auth:sv:${id}`;

/**
 * Checks each signed session against the account's current session version,
 * so changing a password, linking Google or deleting the account signs out
 * other sessions. Versions are cached briefly in the shared cache.
 */
export async function sessionMiddleware(req, res, next) {
  const payload = decodeSession(req);
  req.sessionChecked = true;
  req.sessionUser = null;
  if (!payload) return next();
  const user = { id: payload.sub, email: payload.email, name: payload.name, picture: payload.picture };
  if (!isDatabaseReady()) { req.sessionUser = user; return next(); } // degrade: trust the signature
  try {
    const current = await remember(sessionVersionKey(payload.sub), 60, () => getSessionVersion(payload.sub));
    if (current && current === (payload.sv ?? 1)) req.sessionUser = user;
    else clearSession(res);
  } catch {
    req.sessionUser = user;
  }
  return next();
}

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= PASSWORD_MIN && value.length <= PASSWORD_MAX;
}

async function limit(res, key, max, windowSeconds, message) {
  const allowance = await consumeGenerationAllowance(key, max, windowSeconds);
  if (allowance.allowed) return true;
  res.setHeader('retry-after', String(allowance.retryAfter));
  res.status(429).json({ error: message });
  return false;
}

function authMethods(row) {
  return { password: Boolean(row?.password_hash), google: Boolean(row?.google_sub) };
}

router.post('/signup', async (req, res, next) => {
  try {
    if (!emailAuthReady() || !isDatabaseReady()) return res.status(503).json({ error: 'Accounts are unavailable right now.' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
    const email = cleanEmail(req.body?.email);
    const password = req.body?.password;
    if (!email) return badRequest(res, 'Invalid email');
    if (!validPassword(password)) return badRequest(res, `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters`);
    if (!(await limit(res, `signup:ip:${req.ip}`, 5, 3600, 'Too many sign-ups. Try again later.'))) return;

    const user = await createPasswordUser({ name: name || email.split('@')[0], email, passwordHash: await hashPassword(password) });
    if (!user) return res.status(409).json({ error: 'Email already registered. Sign in instead.' });
    setSession(res, user);
    return res.status(201).json({ user: { id: user.id, email: user.email, name: user.name, picture: user.picture } });
  } catch (error) {
    return next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    if (!emailAuthReady() || !isDatabaseReady()) return res.status(503).json({ error: 'Accounts are unavailable right now.' });
    const email = cleanEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) return badRequest(res, 'Enter your email and password');
    if (!(await limit(res, `login:ip:${req.ip}`, 20, 600, 'Too many attempts. Try again in a few minutes.'))) return;
    if (!(await limit(res, `login:email:${email}`, 8, 600, 'Too many attempts. Try again in a few minutes.'))) return;

    const row = await findUserByEmail(email);
    const ok = row?.password_hash ? await verifyPassword(password, row.password_hash) : await verifyAgainstDummy(password);
    if (!ok) {
      // Same message whether the email exists or not, and whether it is a Google-only account.
      return res.status(401).json({ error: 'Incorrect email or password' });
    }
    const user = publicUser(row);
    setSession(res, user);
    return res.json({ user: { id: user.id, email: user.email, name: user.name, picture: user.picture } });
  } catch (error) {
    return next(error);
  }
});

router.post('/password', async (req, res, next) => {
  try {
    const session = getSessionUser(req);
    if (!session) return res.status(401).json({ error: 'Sign in first' });
    const row = await findUserById(session.id);
    if (!row) return res.status(401).json({ error: 'Sign in first' });
    const { currentPassword, newPassword } = req.body ?? {};
    if (!validPassword(newPassword)) return badRequest(res, `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters`);
    if (!(await limit(res, `password:user:${row.id}`, 8, 600, 'Too many attempts. Try again in a few minutes.'))) return;
    // Accounts that only use Google can set a first password without a current one.
    if (row.password_hash && !(typeof currentPassword === 'string' && await verifyPassword(currentPassword, row.password_hash))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    const sessionVersion = await setUserPassword(row.id, await hashPassword(newPassword));
    await cacheDelete(sessionVersionKey(row.id));
    setSession(res, { ...publicUser(row), sessionVersion }); // keep this device signed in
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

router.get('/google', (req, res) => {
  if (!configReady()) return authError(res, 'Google sign in or account storage is not configured. Set the required environment values and try again.');
  if (!sessionSecretStrong()) return authError(res, 'AUTH_SESSION_SECRET must be at least 32 characters.');
  if (!isDatabaseReady()) return authError(res, 'Account storage is starting up. Please try again in a moment.');

  const flow = req.query.flow === 'signup' ? 'signup' : 'login';
  const requestedNext = typeof req.query.next === 'string' ? req.query.next : '';
  const next = requestedNext.startsWith('/') && !requestedNext.startsWith('//') && !requestedNext.includes('\\') ? requestedNext : '';
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const encodedChallenge = createHash('sha256').update(verifier).digest('base64url');
  const signedState = encodeSigned({ state, verifier, flow, next, issuedAt: Date.now() });
  res.setHeader('Set-Cookie', `${STATE_COOKIE}=${encodeURIComponent(signedState)}; ${cookieOptions(600)}`);

  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: encodedChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  // Keep the verifier only in the signed, short-lived, HttpOnly state cookie.
  return res.redirect(url.toString());
});

router.get('/google/callback', async (req, res) => {
  const jar = cookies(req);
  const stateData = decodeSigned(jar[STATE_COOKIE]);
  res.setHeader('Set-Cookie', `${STATE_COOKIE}=; ${cookieOptions(0)}`);
  if (!configReady()) return authError(res, 'Google sign in or account storage is not configured. Set the required environment values and try again.');
  if (req.query.error) return authError(res, 'Google sign in was cancelled.');
  if (!stateData || stateData.state !== req.query.state || Date.now() - stateData.issuedAt > 10 * 60 * 1000) {
    return authError(res, 'The sign in request expired. Please try again.');
  }

  try {
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(req.query.code || ''),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code',
        code_verifier: stateData.verifier,
      }),
    });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok || !tokens.access_token) throw new Error('Google token exchange failed');

    const profileResponse = await fetch(GOOGLE_PROFILE_URL, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    const profile = await profileResponse.json();
    if (!profileResponse.ok || !profile.sub || !profile.email || profile.email_verified !== true) {
      throw new Error('Google did not return a verified account');
    }

    const account = await upsertGoogleUser(profile);
    await cacheDelete(sessionVersionKey(account.id));
    setSession(res, account);
    const nextPath = typeof stateData.next === 'string' && stateData.next.startsWith('/') && !stateData.next.startsWith('//') ? stateData.next : '';
    const callback = `${frontendUrl()}/auth/callback?status=success&flow=${stateData.flow}${nextPath ? `&next=${encodeURIComponent(nextPath)}` : ''}`;
    return res.redirect(callback);
  } catch (error) {
    console.error('Google OAuth callback failed:', error.message);
    return authError(res, 'Google sign in could not be completed. Please try again.');
  }
});

export function getSessionUser(req) {
  if (req.sessionChecked) return req.sessionUser;
  const payload = decodeSession(req);
  return payload ? { id: payload.sub, email: payload.email, name: payload.name, picture: payload.picture } : null;
}

router.get('/me', async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const user = getSessionUser(req);
  if (!user) return res.json({ user: null });
  let methods = null;
  if (isDatabaseReady()) methods = authMethods(await findUserById(user.id).catch(() => null));
  return res.json({ user: { ...user, methods } });
});

/** Lets the sign-in page explain a missing setup instead of failing at Google. */
router.get('/config', (_req, res) => {
  const missing = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'AUTH_SESSION_SECRET', 'DATABASE_URL']
    .filter((name) => !process.env[name]);
  return res.json({
    google: missing.length === 0,
    email: emailAuthReady(),
    database: isDatabaseReady(),
    // Variable names only, never values, and only outside production.
    missing: process.env.NODE_ENV === 'production' ? [] : missing,
  });
});

router.delete('/account', async (req, res, next) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'You are not signed in.' });
  try {
    await deleteUser(user.id);
    await cacheDelete(sessionVersionKey(user.id));
    clearSession(res);
    return res.json({ deleted: true });
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', (_req, res) => {
  clearSession(res);
  return res.json({ success: true });
});

export default router;
