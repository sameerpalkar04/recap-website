import { consumeGenerationAllowance, peekGenerationAllowance, refundGenerationAllowance } from '../cache/recapCache.js';

/**
 * Limits on new recaps (cached recaps are free), so one person, or everyone together, can't use up the
 * Gemini quota:
 *  - burst:  RECAP_RATE_LIMIT per user or IP per 10 minutes (default 5)
 *  - daily:  RECAP_DAILY_LIMIT per user or IP per day (default 20)
 *  - global: GLOBAL_RECAP_DAILY_LIMIT for the whole site per day (default 0 = off); set it a little under
 *            your Gemini plan's daily request quota.
 * Days run from midnight UTC.
 */
const BURST_WINDOW = 10 * 60;

const limits = () => ({
  burst: Math.max(1, Number(process.env.RECAP_RATE_LIMIT) || 5),
  daily: Math.max(1, Number(process.env.RECAP_DAILY_LIMIT) || 20),
  global: Math.max(0, Number(process.env.GLOBAL_RECAP_DAILY_LIMIT) || 0),
});

function today() {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return { day, secondsLeft: Math.max(60, Math.ceil((midnight - now.getTime()) / 1000)) };
}

const buckets = (identity) => {
  const { day, secondsLeft } = today();
  const max = limits();
  return [
    { name: 'burst', id: identity, limit: max.burst, window: BURST_WINDOW },
    { name: 'daily', id: `daily:${day}:${identity}`, limit: max.daily, window: secondsLeft + 60 },
    ...(max.global ? [{ name: 'global', id: `global:daily:${day}`, limit: max.global, window: secondsLeft + 60 }] : []),
  ];
};

function limitError(bucket, retryAfter) {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  const hours = Math.max(1, Math.round(retryAfter / 3600));
  const message = bucket === 'burst'
    ? `You’ve made a lot of recaps in a row. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
    : bucket === 'daily'
      ? `You’ve used today’s recaps. More are available in about ${hours} hour${hours === 1 ? '' : 's'}.`
      : 'Afterword has reached its recap limit for today. Please try again tomorrow.';
  const error = new Error(message);
  error.status = 429;
  error.retryAfter = retryAfter;
  error.code = bucket === 'global' ? 'GLOBAL_LIMIT' : 'RATE_LIMIT';
  return error;
}

/**
 * Uses one recap from every limit. Throws a 429 if any is used up (and gives back what it took).
 * Returns a refund function to call if the recap then fails, so failures don't count.
 */
export async function chargeRecap(identity) {
  const taken = [];
  for (const bucket of buckets(identity)) {
    const result = await consumeGenerationAllowance(bucket.id, bucket.limit, bucket.window);
    taken.push(bucket.id);
    if (!result.allowed) {
      await Promise.all(taken.map((id) => refundGenerationAllowance(id).catch(() => undefined)));
      throw limitError(bucket.name, result.retryAfter);
    }
  }
  let refunded = false;
  return async () => {
    if (refunded) return;
    refunded = true;
    await Promise.all(taken.map((id) => refundGenerationAllowance(id).catch(() => undefined)));
  };
}

/** What's been used and what's left, for the usage bar. */
export async function recapUsage(identity) {
  const result = {};
  for (const bucket of buckets(identity)) {
    const { used, resetsIn } = await peekGenerationAllowance(bucket.id);
    result[bucket.name] = { used: Math.min(used, bucket.limit), limit: bucket.limit, remaining: Math.max(0, bucket.limit - used), resetsIn };
  }
  return result;
}
