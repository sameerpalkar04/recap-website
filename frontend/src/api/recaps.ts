export type RecapLength = 'brief' | 'standard' | 'detailed';

export interface StoryBeat { text: string; episodes: number[] }
export interface StoryChapter { season: number; title: string; beats: StoryBeat[] }
export interface StoryCharacter { name: string; role: string }
export interface Story {
  chapters: StoryChapter[];
  whereThingsStand: string;
  characters: StoryCharacter[];
}

export interface Recap {
  id: string;
  show: string;
  tmdbId: number | null;
  seasonNo: number;
  episodeNo: number;
  fromSeason: number | null;
  fromEpisode: number | null;
  length: RecapLength;
  summary: string;
  story?: Story | null;
  generatedAt: string;
  shared?: boolean;
  sharedBy?: string | null;
}

export interface GenerateRequest {
  tmdbId: number;
  show: string;
  to: { season: number; episode: number };
  from?: { season: number; episode: number } | null;
  length: RecapLength;
}

export interface GenerateResult {
  recap: Recap;
  cached: boolean;
  persisted: boolean;
  /** For guests: free recaps remaining after this one. */
  guestRecapsLeft: number | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Something went wrong. Please try again.') as Error & { code?: string };
    error.code = data.code;
    throw error;
  }
  return data as T;
}

export function generateRecap({ tmdbId, show, to, from, length }: GenerateRequest): Promise<GenerateResult> {
  return request('/api/recaps/generate', {
    method: 'POST',
    body: JSON.stringify({
      tmdb_id: tmdbId,
      show,
      season_no: to.season,
      episode_no: to.episode,
      ...(from ? { from_season: from.season, from_episode: from.episode } : {}),
      length,
    }),
  });
}

export function askQuestion({ tmdbId, show, to, question }: { tmdbId: number; show: string; to: { season: number; episode: number }; question: string }): Promise<{ answer: string; cached: boolean }> {
  return request('/api/recaps/ask', {
    method: 'POST',
    body: JSON.stringify({ tmdb_id: tmdbId, show, season_no: to.season, episode_no: to.episode, question }),
  });
}

export interface UsageBucket { used: number; limit: number; remaining: number; /** seconds */ resetsIn: number }
export interface RecapUsage {
  burst: UsageBucket;
  daily: UsageBucket;
  global?: UsageBucket;
  /** Guests only: free recaps before signing in. */
  guest: { used: number; limit: number; remaining: number } | null;
  signedIn: boolean;
}

export function getRecapUsage(): Promise<RecapUsage> {
  return request('/api/recaps/usage');
}

export async function getSavedRecaps(): Promise<Recap[]> {
  return (await request<{ recaps: Recap[] }>('/api/recaps/history')).recaps;
}

export async function getSavedRecap(id: string): Promise<Recap> {
  return (await request<{ recap: Recap }>(`/api/recaps/history/${encodeURIComponent(id)}`)).recap;
}

export async function deleteRecap(id: string): Promise<void> {
  await request(`/api/recaps/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function setRecapShared(id: string, shared: boolean): Promise<Recap> {
  return (await request<{ recap: Recap }>(`/api/recaps/history/${encodeURIComponent(id)}/share`, {
    method: 'PATCH',
    body: JSON.stringify({ shared }),
  })).recap;
}

export async function getSharedRecap(id: string): Promise<Recap> {
  return (await request<{ recap: Recap }>(`/api/recaps/shared/${encodeURIComponent(id)}`)).recap;
}

export function shareUrl(id: string): string {
  return `${window.location.origin}/r/${id}`;
}

export function rangeLabel(recap: Pick<Recap, 'seasonNo' | 'episodeNo' | 'fromSeason' | 'fromEpisode'>): string {
  const end = `S${recap.seasonNo} E${recap.episodeNo}`;
  return recap.fromSeason ? `S${recap.fromSeason} E${recap.fromEpisode} – ${end}` : `Through ${end}`;
}

export const LENGTH_LABELS: Record<RecapLength, string> = {
  brief: 'Brief',
  standard: 'Standard',
  detailed: 'Detailed',
};

/** Plain-text version of a recap for the clipboard. */
export function recapAsText(recap: Recap): string {
  const lines = recap.summary
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*#{1,6}\s*/, '').replace(/\*\*/g, '').trim())
    .filter(Boolean)
    .map((line) => (/^season\s+\d+/i.test(line) ? `\n${line}` : `• ${line.replace(/^(?:[-*•]|\d+[.)])\s+/, '')}`));
  return `${recap.show} — ${rangeLabel(recap)}\n${lines.join('\n').trim()}`;
}
