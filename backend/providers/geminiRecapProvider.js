import { GoogleGenAI } from '@google/genai';

const GEMINI_TIMEOUT_MS = 90_000;
let client = null;
let clientKey = '';

export const RECAP_MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.6-flash';

function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    const error = new Error('GEMINI_API_KEY is not configured');
    error.status = 503;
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

function withTimeout(promise, ms) {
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
function providerError(error) {
  if (error.status === 504 || error.status === 503) return error;
  const status = typeof error.status === 'number' ? error.status : 502;
  console.error(`Gemini request failed (${status}):`, String(error.message).slice(0, 300));
  const friendly = new Error(status === 429
    ? 'The recap service is busy right now. Please try again in a minute.'
    : 'The recap service is unavailable right now. Please try again later.');
  friendly.status = status === 429 ? 503 : 502;
  return friendly;
}

export async function generateEpisodeRecap(options) {
  if (process.env.RECAP_PROVIDER === 'mock') {
    const { generateMockRecap } = await import('./mockRecapProvider.js');
    return generateMockRecap(options);
  }
  const ai = getClient();
  const prompt = buildPrompt(options);
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await withTimeout(ai.interactions.create({ model: RECAP_MODEL(), input: prompt }), GEMINI_TIMEOUT_MS);
      const output = result.output_text?.trim();
      if (!output) throw new Error('Gemini returned an empty recap');
      const story = parseStory(output, options);
      // If the model ignored the JSON format, keep its text rather than failing.
      return story ? { story, summary: storyToText(story) } : { story: null, summary: output };
    } catch (error) {
      lastError = error;
      // Retry once on transient provider failures, never on timeouts or bad requests.
      const status = error.status ?? error.code;
      if (status === 504 || (typeof status === 'number' && status >= 400 && status < 500 && status !== 429)) break;
    }
  }
  throw providerError(lastError);
}
