import axios from 'axios';

const RETRYABLE_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN', 'ENOTFOUND', 'EPIPE', 'ERR_NETWORK']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Axios instance that retries idempotent GETs on network errors, 429 and 5xx. */
export function createHttpClient(baseURL, { retries = 2, timeout = 10_000 } = {}) {
  const client = axios.create({ baseURL, timeout });
  client.interceptors.response.use(undefined, async (error) => {
    const config = error.config;
    if (!config || (config.method ?? 'get').toLowerCase() !== 'get') throw error;
    const status = error.response?.status;
    const retryable = RETRYABLE_CODES.has(error.code) || status === 429 || (status >= 500 && status < 600);
    config.__attempt = (config.__attempt ?? 0) + 1;
    if (!retryable || config.__attempt > retries) throw error;
    const retryAfter = Number(error.response?.headers?.['retry-after']);
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 250 * 2 ** (config.__attempt - 1));
    return client.request(config);
  });
  return client;
}
