import { GoogleGenAI } from '@google/genai';
import { describeProviderError, providerHint, publicError } from './providerErrors.js';
import { backupGenerate, backupProvider } from './backupProvider.js';

const GEMINI_TIMEOUT_MS = 90_000;
let client = null;
let clientKey = '';

export const RECAP_MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.6-flash';
/**
 * How long the model "thinks" before answering. Recaps only restate the supplied episode summaries,
 * so low is enough; the model's own default can take over a minute. Options: minimal, low, medium, high.
 */
export const THINKING_LEVEL = () => (process.env.GEMINI_THINKING_LEVEL || 'low').toLowerCase();

/**
 * One text request to Gemini with the standard generateContent call (the same one narration uses).
 * Times out and cancels the request after `timeoutMs`. Returns the model's text.
 */
export async function generateText(prompt, { json = false, timeoutMs = GEMINI_TIMEOUT_MS, label = 'request', model = RECAP_MODEL() } = {}) {
  const ai = getClient();
  const controller = new AbortController();
  const startedAt = Date.now();
  try {
    let text;
    if (process.env.GEMINI_API_STYLE === 'generate') {
      // The classic generateContent call.
      const response = await withTimeout(ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          thinkingConfig: { thinkingLevel: THINKING_LEVEL().toUpperCase() },
          ...(json ? { responseMimeType: 'application/json' } : {}),
          abortSignal: controller.signal,
        },
      }), timeoutMs);
      text = response.text;
    } else {
      // The Interactions API, which Google recommends for current Gemini models (default).
      const result = await withTimeout(ai.interactions.create({
        model,
        input: prompt,
        generation_config: { thinking_level: THINKING_LEVEL() },
      }, {
        // The app retries and switches models itself; the library's own retries re-send a used-up request.
        retries: { strategy: 'none' },
        timeout_ms: timeoutMs,
        fetch_options: { signal: controller.signal },
      }), timeoutMs);
      text = result.output_text;
    }
    console.info(`Gemini ${label} took ${((Date.now() - startedAt) / 1000).toFixed(1)}s (${model}, thinking ${THINKING_LEVEL()})`);
    return (text ?? '').trim();
  } catch (error) {
    if (error.status === 504) console.error(`Gemini ${label} timed out after ${Math.round(timeoutMs / 1000)}s.`);
    throw error;
  } finally {
    controller.abort(); // stops the request if it's still running after a timeout
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Google is busy or rate limiting: worth waiting a moment and trying again. */
/** Out of the model's daily quota: retrying the same model today is pointless. */
export const isDailyQuotaError = (error) => /per day|PerDay|daily/i.test(String(error?.message)) && Number(error?.status ?? error?.statusCode) === 429;
export const isBusyError = (error) => [429, 503].includes(Number(error?.status ?? error?.statusCode)) || /high demand|overloaded|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(String(error?.message));

/** The Gemini models to try in order: GEMINI_MODEL, then GEMINI_FALLBACK_MODELS (or GEMINI_FALLBACK_MODEL), comma-separated. */
export function geminiModelChain() {
  const extra = (process.env.GEMINI_FALLBACK_MODELS || process.env.GEMINI_FALLBACK_MODEL || '').split(',').map((name) => name.trim()).filter(Boolean);
  return [...new Set([RECAP_MODEL(), ...extra])];
}

/** The key itself was rejected: no other model on the same service will work either. */
const isKeyError = (error) => [401, 403].includes(Number(error?.status ?? error?.statusCode)) || /API_KEY_INVALID|API key not valid|API key expired/i.test(String(error?.message));

/**
 * Writes text with whatever is available, in order:
 *   1. each Gemini model in geminiModelChain() (one quick retry when a model is just busy)
 *   2. the backup service (Groq or xAI) if a key is configured
 * Moves on when a model is busy, out of quota, not responding, or (for the backup) when Gemini's key fails.
 * A clear problem with the request itself stops straight away.
 */
export async function generateTextWithRetry(prompt, options = {}) {
  const backup = backupProvider();
  const models = process.env.GEMINI_API_KEY ? geminiModelChain() : [];
  let lastError = models.length ? null : Object.assign(new Error('GEMINI_API_KEY is not configured'), { status: 503, code: 'MISSING_GEMINI_API_KEY' });

  geminiLoop:
  for (const [index, model] of models.entries()) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        return await generateText(prompt, { ...options, model, timeoutMs: backup ? Math.min(options.timeoutMs ?? GEMINI_TIMEOUT_MS, 60_000) : options.timeoutMs });
      } catch (error) {
        lastError = error;
        const next = models[index + 1] ?? (backup ? `${backup.name} (${backup.model})` : null);
        if (isKeyError(error)) { console.warn(`Gemini key rejected${backup ? `; using ${backup.name}` : ''}.`); break geminiLoop; }
        const busy = isBusyError(error) && !isDailyQuotaError(error);
        const status = Number(error.status ?? error.statusCode);
        // Busy, out of quota, not responding, a server error, or a connection problem (no status).
        const movable = isBusyError(error) || !status || status === 504 || status >= 500;
        if (!movable) throw error; // e.g. a bad request: another model won't fix it
        if (busy && attempt === 1 && !next) { console.warn(`Gemini ${model} busy; retrying once.`); await sleep(2000); continue; }
        console.warn(`Gemini ${model} unavailable (${describeProviderError(error).slice(0, 160)})${next ? `; trying ${next}` : ''}.`);
        break;
      }
    }
  }

  if (backup) {
    try {
      return await backupGenerate(prompt, { json: options.json, label: options.label });
    } catch (error) {
      console.error(`Backup AI failed: ${describeProviderError(error)}`);
      // Report the backup's problem only if Gemini wasn't the clearer cause.
      if (!lastError) lastError = error;
      else if (isBusyError(error)) lastError = error;
    }
  }
  throw lastError;
}

export function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    const error = new Error('GEMINI_API_KEY is not configured');
    error.status = 503;
    error.code = 'MISSING_GEMINI_API_KEY';
    throw error;
  }
  if (!client || clientKey !== process.env.GEMINI_API_KEY) {
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    clientKey = process.env.GEMINI_API_KEY;
  }
  return client;
}

const LENGTHS = {
  brief: { full: '4–6', partial: 'up to 6', words: '10–16' },
  standard: { full: '8–10', partial: 'up to 10', words: '12–18' },
  detailed: { full: '12–15', partial: 'up to 15', words: '15–25' },
};

export function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('The recap provider took too long to respond. Please try again.');
      error.status = 504;
      reject(error);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function buildPrompt({ showName, episodes, to, from, length = 'standard' }) {
  const sizes = LENGTHS[length] ?? LENGTHS.standard;
  const bySeason = new Map();
  for (const episode of episodes) {
    if (!bySeason.has(episode.season)) bySeason.set(episode.season, []);
    bySeason.get(episode.season).push(episode);
  }

  const seasons = [...bySeason.entries()].sort(([a], [b]) => a - b);
  const episodeText = seasons.map(([season, list]) => {
    const lines = list.map((episode) => {
      const description = episode.summary === 'No summary available.' ? '' : `: ${episode.summary}`;
      return `E${episode.number} — ${episode.name}${description}`;
    });
    return `Season ${season}\n${lines.join('\n')}`;
  }).join('\n\n');

  const pointLimits = seasons.map(([season, list]) => {
    const isComplete = season < to.season && (!from || season > from.season);
    // Short partial stretches need fewer bullets than a whole season.
    const cap = Math.max(2, Math.min(list.length * 2, Number(sizes.full.split('–')[1])));
    return isComplete
      ? `Season ${season}: write ${sizes.full} concise plot bullets.`
      : `Season ${season}: write up to ${cap} concise plot bullets using only the supplied episodes; do not infer later events.`;
  }).join('\n');

  const scope = from
    ? `Create a spoiler-safe catch-up recap of ${showName} covering only Season ${from.season}, Episode ${from.episode} through Season ${to.season}, Episode ${to.episode}. The viewer already remembers everything before Season ${from.season}, Episode ${from.episode}, so do not recap earlier events.`
    : `Create a spoiler-safe recap of ${showName}, covering only the episode descriptions provided below, through Season ${to.season}, Episode ${to.episode}.`;

  return [
    scope,
    '',
    'Scope and evidence rules:',
    '- The episode descriptions below are the complete and only source of plot facts. Do not use prior knowledge of the show, later episodes, season finales, or character arcs to fill gaps.',
    `- The requested endpoint is Season ${to.season}, Episode ${to.episode}. Never describe anything that happens after it.`,
    '- If a detail is not explicitly supported by these descriptions, leave it out. Fewer accurate points are better than a complete-sounding recap.',
    '',
    'Writing rules:',
    '- One chapter for every season represented in the source, in chronological order.',
    '- Write only the main plot lines and turning points as "beats". Combine related events into a cohesive arc; do not summarize episodes one by one.',
    length === 'detailed'
      ? '- Include the key character motivations and relationships that drive the plot.'
      : '- Leave out minor subplots.',
    `- Each beat is one sentence (about ${sizes.words} words) with no episode titles.`,
    `- ${pointLimits}`,
    '- Use fewer beats if the supplied descriptions do not support the requested count. Never invent or infer plot points to fill a quota.',
    '- For every beat, list the episode numbers (within that season) the beat draws on.',
    '- Give each chapter a short evocative title of 2–5 words that reveals nothing beyond the endpoint.',
    '- "whereThingsStand" is 2–3 sentences describing the situation at the endpoint, so the viewer knows exactly where the next episode picks up.',
    '- "characters" lists up to 6 central characters named in the descriptions, using their full character names, each with a one-sentence role as of the endpoint.',
    '',
    'Respond with JSON only, no markdown fences, matching exactly this shape:',
    '{"chapters":[{"season":1,"title":"string","beats":[{"text":"string","episodes":[1,2]}]}],"whereThingsStand":"string","characters":[{"name":"string","role":"string"}]}',
    '',
    'Episode descriptions (already limited to the requested range):',
    episodeText,
  ].join('\n');
}

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Validates model output into a story; returns null if it is not usable JSON. */
export function parseStory(raw, { to, from } = {}) {
  const text = String(raw ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data;
  try { data = JSON.parse(text.slice(start, end + 1)); } catch { return null; }

  const inRange = (season, episode) => {
    if (to && (season > to.season || (season === to.season && episode > to.episode))) return false;
    if (from && (season < from.season || (season === from.season && episode < from.episode))) return false;
    return true;
  };

  const chapters = (Array.isArray(data.chapters) ? data.chapters : [])
    .map((chapter) => {
      const season = Number(chapter.season);
      if (!Number.isInteger(season) || season < 1) return null;
      const beats = (Array.isArray(chapter.beats) ? chapter.beats : [])
        .map((beat) => ({
          text: clean(typeof beat === 'string' ? beat : beat?.text, 400),
          episodes: [...new Set((Array.isArray(beat?.episodes) ? beat.episodes : []).map(Number))]
            .filter((episode) => Number.isInteger(episode) && episode > 0 && inRange(season, episode))
            .sort((a, b) => a - b)
            .slice(0, 6),
        }))
        .filter((beat) => beat.text)
        .slice(0, 20);
      return beats.length ? { season, title: clean(chapter.title, 80) || `Season ${season}`, beats } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.season - b.season);
  if (!chapters.length) return null;

  return {
    chapters,
    whereThingsStand: clean(data.whereThingsStand, 800),
    characters: (Array.isArray(data.characters) ? data.characters : [])
      .map((character) => ({ name: clean(character?.name, 80), role: clean(character?.role, 240) }))
      .filter((character) => character.name)
      .slice(0, 6),
  };
}

/** Plain-text form used for copying and for clients that predate stories. */
export function storyToText(story) {
  const sections = story.chapters.map((chapter) => [
    `Season ${chapter.season}`,
    ...chapter.beats.map((beat) => `- ${beat.text}`),
  ].join('\n'));
  if (story.whereThingsStand) sections.push(`Where things stand\n- ${story.whereThingsStand}`);
  return sections.join('\n\n');
}

/** Turns provider errors into messages that are safe and useful for users. */
export function providerError(error) {
  if (error.status === 504) { error.expose = true; return error; }
  if (error.code === 'MISSING_GEMINI_API_KEY') {
    console.error('Gemini request skipped: GEMINI_API_KEY is not set in backend/.env.');
    return publicError('Recaps are temporarily unavailable. Please try again later.', 503);
  }
  const hint = providerHint(error);
  console.error(`Gemini request failed: ${describeProviderError(error)}${hint ? ` | ${hint}` : ''}`);
  return isBusyError(error)
    ? publicError('The AI service is very busy right now. Please try again in a minute.', 503)
    : publicError('Recaps are temporarily unavailable. Please try again later.', 502);
}

/**
 * Checks at startup that the API key works and the model exists, so a bad setup shows up in the log
 * straight away instead of as a vague error the first time someone makes a recap. Never throws.
 */
export async function checkGeminiSetup() {
  if (process.env.RECAP_PROVIDER === 'mock') { console.info('Gemini check skipped: RECAP_PROVIDER=mock (test recaps).'); return; }
  if (!process.env.GEMINI_API_KEY) { console.warn('Gemini check: GEMINI_API_KEY is not set; recaps and answers will fail.'); return; }
  try {
    await withTimeout(getClient().models.get({ model: RECAP_MODEL() }), 10_000);
    console.info(`Gemini check: model "${RECAP_MODEL()}" is available.`);
    if (!process.env.GEMINI_FALLBACK_MODEL && !process.env.GEMINI_FALLBACK_MODELS) {
      // Suggest backup models for when the main one is overloaded.
      const names = [];
      const pager = await withTimeout(getClient().models.list({ config: { pageSize: 100 } }), 10_000);
      for await (const model of pager) {
        const name = String(model.name ?? '').replace(/^models\//, '');
        if (/flash/i.test(name) && !/tts|image|audio|live|embedding|preview-tts/i.test(name) && name !== RECAP_MODEL()) names.push(name);
        if (names.length >= 8) break;
      }
      if (names.length) console.info(`Gemini tip: no GEMINI_FALLBACK_MODELS set. Other text models this key can use: ${names.join(', ')}`);
    }
  } catch (error) {
    const hint = providerHint(error);
    console.error(`Gemini check FAILED for model "${RECAP_MODEL()}": ${describeProviderError(error)}${hint ? ` | ${hint}` : ''}`);
  }
}

export async function generateEpisodeRecap(options) {
  if (process.env.RECAP_PROVIDER === 'mock') {
    const { generateMockRecap } = await import('./mockRecapProvider.js');
    return generateMockRecap(options);
  }
  const prompt = buildPrompt(options);
  try {
    const output = await generateTextWithRetry(prompt, { json: true, label: `recap (${options.episodes?.length ?? 0} episodes)` });
    if (!output) throw new Error('Gemini returned an empty recap');
    const story = parseStory(output, options);
    // If the model ignored the JSON format, keep its text rather than failing.
    return story ? { story, summary: storyToText(story) } : { story: null, summary: output };
  } catch (error) {
    throw providerError(error);
  }
}
