import { createHash } from 'node:crypto';
import express from 'express';
import { cacheGet, cacheSet, consumeGenerationAllowance, refundGenerationAllowance } from '../cache/recapCache.js';
import { synthesizeSpeech, TTS_ACCENTS, TTS_MAX_CHARS, TTS_MODEL, TTS_VOICES, ttsEnabled } from '../providers/geminiTtsProvider.js';
import { getSessionUser } from './auth.js';

const router = express.Router();
const AUDIO_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_CACHED_BYTES = 2_500_000;
const LOCAL_LIMIT = 40;
const local = new Map(); // small fallback when Redis is unavailable; audio is too big for the general cache

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

export function parseTtsRequest(body = {}) {
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) throw badRequest('text is required');
  if (text.length > TTS_MAX_CHARS) throw badRequest(`text must be ${TTS_MAX_CHARS} characters or fewer`);
  const gender = body.gender ?? 'female';
  const accent = body.accent ?? 'us';
  if (!TTS_VOICES[gender]) throw badRequest('gender must be female or male');
  if (!TTS_ACCENTS[accent]) throw badRequest(`accent must be one of ${Object.keys(TTS_ACCENTS).join(', ')}`);
  return { text, gender, accent };
}

function cacheKey({ text, gender, accent }) {
  return `tts:${createHash('sha256').update(`v4:${TTS_MODEL()}:${TTS_VOICES[gender].name}:${accent}:${text}`).digest('hex')}`;
}

router.get('/config', (_req, res) => {
  res.json({
    enabled: ttsEnabled(),
    voices: Object.fromEntries(Object.entries(TTS_VOICES).map(([gender, voice]) => [gender, voice.name])),
    accents: Object.keys(TTS_ACCENTS),
  });
});

router.post('/', async (req, res, next) => {
  try {
    if (!ttsEnabled()) return res.status(503).json({ error: 'AI narration is not configured.' });
    const request = parseTtsRequest(req.body ?? {});
    const key = cacheKey(request);

    let entry = local.get(key) ?? await cacheGet(key);
    if (!entry) {
      // Only uncached audio costs money, so only it counts toward the limit.
      const user = getSessionUser(req);
      const allowance = await consumeGenerationAllowance(
        `tts:${user ? `user:${user.id}` : `ip:${req.ip}`}`,
        Number(process.env.TTS_RATE_LIMIT) || 150,
        600,
      );
      if (!allowance.allowed) {
        res.setHeader('retry-after', String(allowance.retryAfter));
        return res.status(429).json({ error: 'Narration limit reached. Try again shortly.' });
      }
      const identity = `tts:${user ? `user:${user.id}` : `ip:${req.ip}`}`;
      let audio;
      let mimeType;
      try {
        ({ audio, mimeType } = await synthesizeSpeech(request));
      } catch (error) {
        await refundGenerationAllowance(identity).catch(() => undefined); // failed clips don't count
        throw error;
      }
      entry = { mimeType, data: audio.toString('base64') };
      if (audio.length <= MAX_CACHED_BYTES) {
        await cacheSet(key, entry, AUDIO_TTL_SECONDS, { localFallback: false });
        local.set(key, entry);
        while (local.size > LOCAL_LIMIT) local.delete(local.keys().next().value);
      }
    }

    const audio = Buffer.from(entry.data, 'base64');
    res.setHeader('content-type', entry.mimeType);
    res.setHeader('content-length', String(audio.length));
    res.setHeader('cache-control', 'private, max-age=86400');
    return res.end(audio);
  } catch (error) {
    return next(error);
  }
});

export default router;
