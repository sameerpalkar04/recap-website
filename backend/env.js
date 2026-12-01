/**
 * Loads configuration and fills in sensible defaults, so the rest of the backend can simply read
 * process.env. Import this first.
 *
 * Locally: reads backend/.env (and a root .env, used by Docker Compose).
 * On Vercel: settings come from the project's Environment Variables; this module also derives the
 * site address, secure cookies, proxy trust and the Google callback URL, and accepts the variable
 * names that Vercel's Neon and Upstash integrations create.
 */
import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDirectory = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(backendDirectory, '.env'), quiet: true });
dotenv.config({ path: resolve(backendDirectory, '../.env'), quiet: true });

const env = process.env;
const setDefault = (name, value) => { if (!env[name] && value) env[name] = value; };

// Storage: accept the names Vercel's integrations use (Neon: POSTGRES_URL / DATABASE_URL; Upstash: KV_URL / REDIS_URL).
setDefault('DATABASE_URL', env.POSTGRES_URL || env.POSTGRES_PRISMA_URL || env.NEON_DATABASE_URL);
setDefault('REDIS_URL', env.KV_URL || env.UPSTASH_REDIS_URL || env.REDIS_TLS_URL);
// Hosted Postgres (Neon and similar) requires TLS.
if (/sslmode=require|neon\.tech/i.test(env.DATABASE_URL || '')) setDefault('DATABASE_SSL', 'true');

export const onVercel = Boolean(env.VERCEL);

if (onVercel) {
  const productionHost = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL;
  setDefault('FRONTEND_URL', productionHost && `https://${productionHost}`);
  setDefault('CORS_ORIGIN', env.FRONTEND_URL);
  setDefault('TRUST_PROXY', 'true');          // client IPs come from Vercel's proxy (rate limits use them)
  setDefault('AUTH_COOKIE_SECURE', 'true');   // always HTTPS
  setDefault('DATABASE_POOL_SIZE', '3');      // many small instances, so few connections each
}

// Google sign-in callback: derived from the site address unless set explicitly.
if (env.FRONTEND_URL && !env.GOOGLE_REDIRECT_URI && onVercel) {
  env.GOOGLE_REDIRECT_URI = `${env.FRONTEND_URL.replace(/\/$/, '')}/api/auth/google/callback`;
}
