import { getCachedRecap, recapCacheId, saveCachedRecap, singleFlight } from '../cache/recapCache.js';
import { fetchEpisodes, resolveShow } from '../integrations/tvmazeClient.js';
import { generateEpisodeRecap } from '../providers/geminiRecapProvider.js';

export const RECAP_LENGTHS = ['brief', 'standard', 'detailed'];

/**
 * Returns a recap for the requested range. Cached recaps are shared by
 * everyone (signed in or not) because they contain no personal data.
 * `beforeGenerate` runs only on a cache miss, so rate limits apply to
 * real model calls and not to cached reads.
 */
export async function generateRecap({ tmdbId, show, to, from = null, length = 'standard', beforeGenerate }) {
  const resolved = await resolveShow({ tmdbId, name: show });
  const id = recapCacheId({ tvmazeId: resolved.id, to, from, length });

  const cached = await getCachedRecap(id);
  if (cached) return { recap: { ...cached, tmdbId: tmdbId ?? cached.tmdbId ?? null }, cached: true };

  if (beforeGenerate) await beforeGenerate();

  // Only one replica writes a given recap; the others wait for its result.
  return singleFlight(`recap:${id}`, {
    check: async () => {
      const ready = await getCachedRecap(id);
      return ready ? { recap: { ...ready, tmdbId: tmdbId ?? ready.tmdbId ?? null }, cached: true } : null;
    },
    work: async () => {
      const episodes = await fetchEpisodes(resolved.id, { from, to });
      if (episodes.length === 0) {
        const error = new Error(`No episodes found for ${resolved.name} in that range.`);
        error.status = 404;
        throw error;
      }

      const { summary, story } = await generateEpisodeRecap({ showName: resolved.name, episodes, to, from, length, tmdbId });
      const recap = {
        id,
        show: resolved.name,
        tmdbId: tmdbId ?? null,
        seasonNo: to.season,
        episodeNo: to.episode,
        fromSeason: from?.season ?? null,
        fromEpisode: from?.episode ?? null,
        length,
        summary,
        story,
        generatedAt: new Date().toISOString(),
      };
      await saveCachedRecap(recap);
      return { recap, cached: false };
    },
  });
}
