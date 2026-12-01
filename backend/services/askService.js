import { createHash } from 'node:crypto';
import { remember } from '../cache/recapCache.js';
import { fetchEpisodes, resolveShow } from '../integrations/tvmazeClient.js';
import { answerQuestion } from '../providers/geminiAnswerProvider.js';

export const MAX_QUESTION_LENGTH = 300;

const normalizeQuestion = (question) => question.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Answers a question using only episodes up to `to`. Answers are shared by everyone who asks the same
 * question at the same point in the same show, so repeat questions don't cost a model call.
 * `beforeAnswer` runs only on a cache miss (for rate limiting).
 */
export async function askAboutShow({ tmdbId, show, to, question, beforeAnswer }) {
  const resolved = await resolveShow({ tmdbId, name: show });
  const provider = process.env.RECAP_PROVIDER === 'mock' ? 'mock' : process.env.GEMINI_MODEL || 'default';
  const digest = createHash('sha256').update(normalizeQuestion(question)).digest('hex').slice(0, 24);
  const key = `ask:v1:${provider}:${resolved.id}:${to.season}.${to.episode}:${digest}`;
  let fresh = false;
  const answer = await remember(key, 7 * 24 * 60 * 60, async () => {
    if (beforeAnswer) await beforeAnswer();
    fresh = true;
    const episodes = await fetchEpisodes(resolved.id, { from: null, to });
    if (!episodes.length) {
      const error = new Error('No episodes found for that point in the show.');
      error.status = 404;
      throw error;
    }
    return answerQuestion({ showName: resolved.name, episodes, to, question });
  });
  return { answer, cached: !fresh };
}
