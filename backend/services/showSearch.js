import { remember } from '../cache/recapCache.js';
import { getMostRatedShows, getPopularShows, getTopRatedShows, getTrendingShows, searchShows as searchTmdb } from '../integrations/tmdbClient.js';
import { rankShows } from './fuzzyMatch.js';

const HOUR = 60 * 60;
const CATALOGUE_PAGES = 15; // 20 shows a page from each list: roughly 800-900 distinct well-known shows
const FIELDS = ['id', 'name', 'original_name', 'overview', 'poster_path', 'backdrop_path', 'first_air_date', 'vote_average', 'vote_count', 'popularity', 'genre_ids', 'origin_country', 'original_language'];

const slim = (show) => Object.fromEntries(FIELDS.filter((field) => show[field] !== undefined).map((field) => [field, show[field]]));

async function loadCatalogue() {
  const pages = Array.from({ length: CATALOGUE_PAGES }, (_, index) => index + 1);
  const lists = [];
  // A few requests at a time to stay well inside TMDB's rate limits.
  for (let start = 0; start < pages.length; start += 5) {
    const batch = pages.slice(start, start + 5);
    const results = await Promise.allSettled(batch.flatMap((page) => [getMostRatedShows(page), getPopularShows(page), getTopRatedShows(page)]));
    results.forEach((result) => { if (result.status === 'fulfilled') lists.push(...(result.value.results ?? [])); });
  }
  lists.push(...((await getTrendingShows().catch(() => null))?.results ?? []));
  const shows = [...new Map(lists.map((show) => [show.id, slim(show)])).values()];
  return shows.length ? shows : null; // don't cache an empty catalogue
}

// Kept in process memory too, so a search doesn't parse it from Redis each time.
let catalogue = { shows: null, loadedAt: 0, pending: null };

/** The cached catalogue if it's ready; otherwise starts loading it and returns null rather than making the search wait. */
function peekCatalogue() {
  const fresh = catalogue.shows && Date.now() - catalogue.loadedAt < 6 * HOUR * 1000;
  if (!fresh && !catalogue.pending) {
    catalogue.pending = remember('search:catalogue:v2', 24 * HOUR, loadCatalogue)
      .then((shows) => { if (shows) catalogue = { shows, loadedAt: Date.now(), pending: null }; else catalogue.pending = null; })
      .catch((error) => { console.error('Show catalogue failed to load:', error.message); catalogue.pending = null; });
  }
  return catalogue.shows;
}

export function warmSearchCatalogue() {
  if (process.env.TMDB_API_KEY) peekCatalogue();
}

const PAGE_SIZE = 20;

/**
 * Typo-tolerant show search. Merges TMDB's own search (exact words) with a fuzzy match against
 * a catalogue of well-known shows, then ranks by title closeness plus how well-known the show is.
 */
export async function fuzzySearchShows(query, page = 1) {
  if (page > 1) {
    // Later pages: TMDB's own pages, ranked within the page.
    const direct = await searchTmdb(query, page);
    return { ...direct, results: rankShows(query, direct.results ?? []).map((entry) => entry.show) };
  }

  const shows = peekCatalogue() ?? [];
  const direct = await searchTmdb(query, 1).catch(() => ({ results: [], total_pages: 0 }));
  let candidates = [...(direct.results ?? []), ...rankShows(query, shows, { minimumScore: 0.72 }).slice(0, 15).map((entry) => entry.show)];
  let ranked = rankShows(query, dedupe(candidates));

  // Still nothing close: search TMDB for each longer word on its own (in case one is spelt right) and for
  // its first four letters, since typos usually come later in a word ("wednsday" → "wedn" → Wednesday).
  if (!ranked.length || ranked[0].text < 0.75) {
    const words = [...new Set(query.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4))].slice(0, 3);
    const probes = [...new Set([...words, ...words.filter((word) => word.length >= 5).map((word) => word.slice(0, 4))])];
    const extra = await Promise.all(probes.map((probe) => searchTmdb(probe, 1).then((result) => result.results ?? []).catch(() => [])));
    candidates = [...candidates, ...extra.flat()];
    ranked = rankShows(query, dedupe(candidates));
  }

  // Keep TMDB's own hits even when they score low (it may match on alternative titles), but drop unrelated fuzzy guesses.
  // When there's a strong match, also drop TMDB's hits that look nothing like the query.
  const directIds = new Set((direct.results ?? []).map((show) => show.id));
  const strongMatch = ranked.length > 0 && ranked[0].text >= 0.85;
  const floor = strongMatch ? 0.62 : 0.55;
  const results = ranked.filter((entry) => entry.text >= floor || (directIds.has(entry.show.id) && !strongMatch)).slice(0, PAGE_SIZE).map((entry) => entry.show);
  return { page: 1, results, total_pages: results.length ? Math.max(1, direct.total_pages ?? 1) : 0, total_results: direct.total_results ?? results.length };
}

function dedupe(shows) {
  return [...new Map(shows.map((show) => [show.id, show])).values()];
}

export function cachedFuzzySearch(query, page = 1) {
  const key = `search:fuzzy:v5:${query.toLowerCase().replace(/\s+/g, ' ').trim()}:${page}`;
  // Short TTL while the catalogue is still loading, so results improve once it's ready.
  return catalogue.shows ? remember(key, HOUR, () => fuzzySearchShows(query, page)) : fuzzySearchShows(query, page);
}
