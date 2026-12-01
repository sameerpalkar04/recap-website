import { getSeasonEpisodes, getShowDetails } from '../integrations/tmdbClient.js';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * What's aired since a given episode: how many episodes, the next one to watch, and the latest one.
 * Only seasons from the user's current season onward are looked at (all cached for hours).
 */
export async function episodesSince(tmdbId, season, episode) {
  const show = await getShowDetails(tmdbId);
  const seasons = (show.seasons ?? []).filter((item) => item.season_number >= season).slice(0, 12);
  const lists = await Promise.all(seasons.map((item) => getSeasonEpisodes(tmdbId, item.season_number)
    .then((data) => ({ season: item.season_number, episodes: data.episodes ?? [] }))
    .catch(() => ({ season: item.season_number, episodes: [] }))));
  const now = today();
  let count = 0;
  let next = null;
  let latest = null;
  for (const list of lists) {
    for (const item of list.episodes) {
      if (!item.air_date || item.air_date > now) continue;
      const after = list.season > season || (list.season === season && item.episode_number > episode);
      if (!after) continue;
      count += 1;
      const ref = { season: list.season, episode: item.episode_number, name: item.name ?? '' };
      if (!next) next = ref;
      latest = ref;
    }
  }
  return { newEpisodes: count, next, latest, posterPath: show.poster_path ?? null, showName: show.name ?? '' };
}
