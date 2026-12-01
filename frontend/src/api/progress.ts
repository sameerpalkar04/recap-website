export interface EpisodeRef { season: number; episode: number; name?: string }

export interface WatchProgress {
  tmdbId: number;
  show: string;
  season: number;
  episode: number;
  updatedAt: string;
  /** Episodes that have aired after this one (the user may or may not have watched them). */
  newEpisodes: number;
  next: EpisodeRef | null;
  latest: EpisodeRef | null;
  posterPath: string | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data as T;
}

export async function listProgress(): Promise<WatchProgress[]> {
  return (await request<{ progress: WatchProgress[] }>('/api/progress')).progress;
}

export async function getProgress(tmdbId: number): Promise<WatchProgress | null> {
  return (await request<{ progress: WatchProgress | null }>(`/api/progress/${tmdbId}`)).progress;
}

export async function saveProgress(tmdbId: number, show: string, position: { season: number; episode: number }): Promise<WatchProgress> {
  return (await request<{ progress: WatchProgress }>(`/api/progress/${tmdbId}`, { method: 'PUT', body: JSON.stringify({ show, ...position }) })).progress;
}

export async function clearProgress(tmdbId: number): Promise<void> {
  await request(`/api/progress/${tmdbId}`, { method: 'DELETE' });
}
