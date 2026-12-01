import { describeProviderError } from './providerErrors.js';

/**
 * A second AI service used when Gemini is overloaded, out of quota or not responding.
 * Both supported services use the common OpenAI-style "chat completions" API:
 *   - Groq (free tier):  GROQ_API_KEY, optional GROQ_MODEL
 *   - xAI Grok (paid):   XAI_API_KEY,  optional XAI_MODEL
 * If both keys are set, BACKUP_PROVIDER=groq|xai picks one (Groq by default).
 */
const PRESETS = {
  groq: { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyVar: 'GROQ_API_KEY', modelVar: 'GROQ_MODEL', defaultModel: 'openai/gpt-oss-120b' },
  xai: { name: 'xAI Grok', baseUrl: 'https://api.x.ai/v1', keyVar: 'XAI_API_KEY', modelVar: 'XAI_MODEL', defaultModel: 'grok-4-fast' },
};

/** The configured backup service, or null if no key is set. */
export function backupProvider() {
  const preferred = (process.env.BACKUP_PROVIDER || '').toLowerCase();
  const order = preferred && PRESETS[preferred] ? [preferred, ...Object.keys(PRESETS).filter((key) => key !== preferred)] : Object.keys(PRESETS);
  for (const id of order) {
    const preset = PRESETS[id];
    const apiKey = process.env[preset.keyVar];
    if (apiKey) return { id, ...preset, apiKey, model: process.env[preset.modelVar] || preset.defaultModel };
  }
  return null;
}

/** Sends one prompt to the backup service and returns its text. Errors carry `status` like Gemini's. */
export async function backupGenerate(prompt, { json = false, timeoutMs = 60_000, label = 'request' } = {}) {
  const provider = backupProvider();
  if (!provider) throw Object.assign(new Error('No backup AI service is configured'), { status: 503, code: 'NO_BACKUP' });
  const startedAt = Date.now();
  let response;
  try {
    response = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${provider.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: provider.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
    throw Object.assign(new Error(timedOut ? `${provider.name} took too long to respond.` : `${provider.name} could not be reached: ${error.message}`), { status: timedOut ? 504 : 502 });
  }
  const body = await response.text();
  if (!response.ok) {
    let message = body.slice(0, 500);
    try { message = JSON.parse(body)?.error?.message ?? message; } catch { /* not JSON */ }
    throw Object.assign(new Error(`${provider.name}: ${message}`), { status: response.status, body });
  }
  const text = JSON.parse(body)?.choices?.[0]?.message?.content ?? '';
  console.info(`${provider.name} ${label} took ${((Date.now() - startedAt) / 1000).toFixed(1)}s (${provider.model})`);
  return String(text).trim();
}

/** Startup check for the backup service: is the key accepted and the model available? Never throws. */
export async function checkBackupSetup() {
  const provider = backupProvider();
  if (!provider) { console.info('Backup AI: none configured (set GROQ_API_KEY to use Groq when Gemini is unavailable).'); return; }
  try {
    const response = await fetch(`${provider.baseUrl}/models`, { headers: { authorization: `Bearer ${provider.apiKey}` }, signal: AbortSignal.timeout(10_000) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body?.error?.message ?? `HTTP ${response.status}`), { status: response.status });
    const ids = (body.data ?? []).map((model) => model.id);
    if (ids.includes(provider.model)) console.info(`Backup AI check: ${provider.name} model "${provider.model}" is available.`);
    else console.warn(`Backup AI check: ${provider.name} key works, but model "${provider.model}" isn't listed. Set ${provider.modelVar} to one of: ${ids.filter((id) => !/whisper|guard|tts|embed|orpheus|allam/i.test(id)).slice(0, 10).join(', ')}`);
  } catch (error) {
    console.error(`Backup AI check FAILED for ${provider.name}: ${describeProviderError(error)} | Check ${provider.keyVar} in backend/.env.`);
  }
}
