import { createHash, randomUUID } from 'node:crypto';
import { createClient } from 'redis';

const CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;
const LOCAL_LIMIT = 500;
const local = new Map(); // key -> { value, expiresAt }
const localRateLimits = new Map();
const inFlight = new Map(); // key -> Promise, for single-instance de-duplication
let redis = null;
let cacheInitialized = false;

export async function initializeCache() {
  if (cacheInitialized) return;
  cacheInitialized = true;
  if (!process.env.REDIS_URL) {
    console.warn('REDIS_URL is not configured; caches and rate limits are per-instance only.');
    return;
  }

  redis = createClient({
    url: process.env.REDIS_URL,
    socket: { connectTimeout: 3000, reconnectStrategy: (retries) => Math.min(retries * 200, 5000) },
  });
  let lastRedisError = '';
  redis.on('error', (error) => {
    const message = error.message || error.code || String(error);
    if (message !== lastRedisError) console.error('Redis connection error:', message);
    lastRedisError = message;
  });
  redis.on('ready', () => { lastRedisError = ''; console.log('Connected to shared Redis cache'); });
  // Never block startup on Redis: the client keeps reconnecting in the
  // background and the process-local cache covers the gap.
  const connecting = redis.connect().catch((error) => {
    console.error('Could not connect to Redis:', error.message);
  });
  const timedOut = await Promise.race([
    connecting.then(() => false),
    new Promise((resolve) => setTimeout(() => resolve(true), 3000).unref()),
  ]);
  if (timedOut) console.warn('Redis not reachable yet; using process-local cache until it connects.');
}

export function isCacheShared() {
  return Boolean(redis?.isReady);
}

function localGet(key) {
  const entry = local.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) { local.delete(key); return null; }
  return entry.value;
}

function localSet(key, value, ttlSeconds) {
  local.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  while (local.size > LOCAL_LIMIT) local.delete(local.keys().next().value);
}

export async function cacheGet(key) {
  if (redis?.isReady) {
    try {
      const value = await redis.get(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      console.error('Redis read failed; checking local cache:', error.message);
    }
  }
  return localGet(key);
}

export async function cacheSet(key, value, ttlSeconds, { localFallback = true } = {}) {
  if (redis?.isReady) {
    try {
      await redis.set(key, JSON.stringify(value), { EX: ttlSeconds });
      return;
    } catch (error) {
      console.error('Redis write failed; storing in process memory:', error.message);
    }
  }
  if (localFallback) localSet(key, value, ttlSeconds);
}

export async function cacheDelete(key) {
  local.delete(key);
  if (redis?.isReady) await redis.del(key).catch(() => undefined);
}

/**
 * Read-through cache shared by every backend replica. Concurrent callers in
 * the same process share one in-flight request.
 */
export async function remember(key, ttlSeconds, load) {
  const cached = await cacheGet(key);
  if (cached !== null) return cached;
  if (inFlight.has(key)) return inFlight.get(key);
  const pending = (async () => {
    const value = await load();
    if (value !== undefined && value !== null) await cacheSet(key, value, ttlSeconds);
    return value;
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `work` while holding a lock across all replicas. If another replica
 * holds the lock, waits for it to publish a result with `check` instead of
 * doing the same expensive work twice. Falls back to running `work` if the
 * lock holder disappears.
 */
export async function singleFlight(key, { ttlSeconds = 120, waitMs = 110_000, check, work }) {
  if (inFlight.has(`lock:${key}`)) return inFlight.get(`lock:${key}`);

  const run = (async () => {
    if (!redis?.isReady) return work();
    const token = randomUUID();
    const lockKey = `lock:${key}`;
    let acquired = false;
    try {
      acquired = (await redis.set(lockKey, token, { NX: true, EX: ttlSeconds })) === 'OK';
    } catch {
      return work();
    }
    if (acquired) {
      try {
        return await work();
      } finally {
        // Release only our own lock.
        await redis.eval(
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
          { keys: [lockKey], arguments: [token] },
        ).catch(() => undefined);
      }
    }
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      await sleep(1000);
      const result = await check();
      if (result) return result;
      const holder = await redis.get(lockKey).catch(() => null);
      if (!holder) return work();
    }
    const error = new Error('This recap is still being written. Please try again in a moment.');
    error.status = 503;
    throw error;
  })().finally(() => inFlight.delete(`lock:${key}`));

  inFlight.set(`lock:${key}`, run);
  return run;
}

export function recapCacheId({ tvmazeId, to, from, length }) {
  const range = from ? `${from.season}.${from.episode}-` : '';
  const provider = process.env.RECAP_PROVIDER === 'mock' ? 'mock' : process.env.GEMINI_MODEL || 'gemini-3.6-flash';
  const version = `prompt-v5:${provider}`;
  return createHash('sha256').update(`${version}:tvmaze:${tvmazeId}:${range}${to.season}.${to.episode}:${length}`).digest('hex');
}

export function getCachedRecap(id) {
  return cacheGet(`recap:${id}`);
}

export async function saveCachedRecap(recap) {
  await cacheSet(`recap:${recap.id}`, recap, CACHE_TTL_SECONDS);
  return recap;
}

/**
 * Gives back one use of an allowance, e.g. when the model call it paid for failed, so an outage
 * doesn't lock people out. Never goes below zero and keeps the window's expiry.
 */
/** How much of an allowance has been used, without using any. */
export async function peekGenerationAllowance(identity) {
  if (redis?.isReady) {
    try {
      const key = `rate:recap:${identity}`;
      const [count, ttl] = await Promise.all([redis.get(key), redis.ttl(key)]);
      return { used: Math.max(0, Number(count) || 0), resetsIn: ttl > 0 ? ttl : 0 };
    } catch (error) {
      console.error('Redis rate limit read failed:', error.message);
    }
  }
  const current = localRateLimits.get(identity);
  if (!current || current.expiresAt <= Date.now()) return { used: 0, resetsIn: 0 };
  return { used: current.count, resetsIn: Math.ceil((current.expiresAt - Date.now()) / 1000) };
}

export async function refundGenerationAllowance(identity) {
  if (redis?.isReady) {
    try {
      const key = `rate:recap:${identity}`;
      const count = await redis.decr(key);
      if (count < 0) await redis.incr(key); // back to zero, keeping the window's expiry
      return;
    } catch (error) {
      console.error('Redis rate limit refund failed:', error.message);
    }
  }
  const current = localRateLimits.get(identity);
  if (current && current.count > 0) current.count -= 1;
}

export async function consumeGenerationAllowance(identity, limit = Number(process.env.RECAP_RATE_LIMIT) || 5, windowSeconds = 600) {
  if (redis?.isReady) {
    try {
      const key = `rate:recap:${identity}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, windowSeconds);
      return { allowed: count <= limit, retryAfter: Math.max(1, await redis.ttl(key)) };
    } catch (error) {
      console.error('Redis rate limit failed; using process-local limit:', error.message);
    }
  }

  const now = Date.now();
  if (localRateLimits.size > 10_000) {
    for (const [key, value] of localRateLimits) {
      if (value.expiresAt <= now) localRateLimits.delete(key);
    }
  }
  const current = localRateLimits.get(identity);
  const expiresAt = now + windowSeconds * 1000;
  if (!current || current.expiresAt <= now) {
    localRateLimits.set(identity, { count: 1, expiresAt });
    return { allowed: true, retryAfter: windowSeconds };
  }
  current.count += 1;
  return { allowed: current.count <= limit, retryAfter: Math.max(1, Math.ceil((current.expiresAt - now) / 1000)) };
}

export async function closeCache() {
  if (redis?.isOpen) await redis.quit();
}
