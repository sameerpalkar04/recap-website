import { rankShowsFuzzily } from './fuzzySearch';

export const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';

export interface TVShow {
  id: number;
  name: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  overview: string;
  first_air_date?: string;
  vote_average?: number;
}

export interface SeasonInfo {
  season_number: number;
  name: string;
  episode_count: number;
  air_date: string | null;
}

export interface ShowDetails extends TVShow {
  last_air_date: string | null;
  status: string;
  genres: string[];
  networks: string[];
  number_of_seasons: number;
  number_of_episodes: number;
  seasons: SeasonInfo[];
}

export interface EpisodeInfo {
  episode_number: number;
  name: string;
  air_date: string | null;
  runtime: number | null;
  still_path?: string | null;
}

export interface CastMember {
  name: string;
  character: string;
  profile_path: string | null;
  episode_count: number;
}

interface ShowListResponse {
  results: TVShow[];
  page: number;
  total_pages: number;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result as T;
}

export function fetchPopularShowPage(page = 1): Promise<ShowListResponse> {
  return getJson(`/api/shows/popular?page=${page}`);
}

export async function fetchPopularShows(page = 1): Promise<TVShow[]> {
  return (await fetchPopularShowPage(page)).results;
}

export async function fetchTrendingShows(): Promise<TVShow[]> {
  return (await getJson<ShowListResponse>('/api/shows/trending')).results;
}

export function fetchShowDetails(id: number): Promise<ShowDetails> {
  return getJson(`/api/shows/${id}`);
}

const seasonCache = new Map<string, Promise<EpisodeInfo[]>>();

export function fetchSeasonEpisodes(id: number, season: number): Promise<EpisodeInfo[]> {
  const key = `${id}:${season}`;
  if (!seasonCache.has(key)) {
    const request = getJson<{ episodes: EpisodeInfo[] }>(`/api/shows/${id}/season/${season}`).then((data) => data.episodes);
    request.catch(() => seasonCache.delete(key));
    seasonCache.set(key, request);
  }
  return seasonCache.get(key)!;
}

const castCache = new Map<number, Promise<CastMember[]>>();

export function fetchShowCast(id: number): Promise<CastMember[]> {
  if (!castCache.has(id)) {
    const request = getJson<{ cast: CastMember[] }>(`/api/shows/${id}/cast`).then((data) => data.cast);
    request.catch(() => castCache.delete(id));
    castCache.set(id, request);
  }
  return castCache.get(id)!;
}

export async function searchShows(query: string, page = 1): Promise<ShowListResponse> {
  const params = new URLSearchParams({ q: query, page: String(page) });
  const result = await getJson<ShowListResponse>(`/api/shows/search?${params}`);
  if (result.results.length) {
    return { ...result, results: rankShowsFuzzily(query, result.results) };
  }

  // When TMDB has no direct hit, search individual words and fuzzy-rank their titles.
  const normalizedQuery = query.toLocaleLowerCase().trim();
  const terms = [...new Set(normalizedQuery.split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && word !== normalizedQuery))].slice(0, 3);
  let candidates = (await Promise.all(terms.map(async (term) => {
    const paramsForTerm = new URLSearchParams({ q: term, page: '1' });
    return (await getJson<ShowListResponse>(`/api/shows/search?${paramsForTerm}`)).results;
  }))).flat();

  // For a one-word typo, popular catalogue titles provide a small local candidate set.
  if (!candidates.length && normalizedQuery.length >= 3) {
    const popularPages = await Promise.all([1, 2, 3].map((popularPage) => fetchPopularShowPage(popularPage)));
    candidates = popularPages.flatMap((popularPage) => popularPage.results);
  }

  const uniqueCandidates = [...new Map(candidates.map((show) => [show.id, show])).values()];
  const matches = rankShowsFuzzily(query, uniqueCandidates, 0.45);
  return { ...result, results: matches, total_pages: matches.length ? 1 : 0, page: 1 };
}

export async function fetchShowByName(name: string): Promise<TVShow | null> {
  const result = await searchShows(name);
  return result.results[0] ?? null;
}

export function getPosterUrl(path: string | null | undefined, size: 'w185' | 'w342' | 'w500' = 'w342'): string | null {
  return path ? `${IMAGE_BASE_URL}/${size}${path}` : null;
}

export function getBackdropUrl(path: string | null | undefined, size: 'w780' | 'w1280' | 'original' = 'w1280'): string | null {
  return path ? `${IMAGE_BASE_URL}/${size}${path}` : null;
}

export function getStillUrl(path: string | null | undefined, size: 'w300' | 'original' = 'w300'): string | null {
  return path ? `${IMAGE_BASE_URL}/${size}${path}` : null;
}

export function getProfileUrl(path: string | null | undefined): string | null {
  return path ? `${IMAGE_BASE_URL}/w185${path}` : null;
}

export function showPath(show: Pick<TVShow, 'id'>): string {
  return `/show/${show.id}`;
}

export function yearOf(date?: string | null): string {
  return date ? date.slice(0, 4) : '';
}
