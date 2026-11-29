import { useEffect, useMemo, useState } from 'react';
import type { Story, StoryBeat } from '../api/recaps';
import type { CastMember, EpisodeInfo } from '../api/tmdb';
import { fetchSeasonEpisodes, fetchShowCast } from '../api/tmdb';

export interface StoryMedia {
  episode: (season: number, episode: number) => EpisodeInfo | undefined;
  /** First episode in the beat that has a still image. */
  beatEpisode: (season: number, beat: StoryBeat) => EpisodeInfo | undefined;
  person: (characterName: string) => CastMember | undefined;
  ready: boolean;
}

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Matches a character named by the model to the TMDB cast list. */
export function matchCharacter(name: string, cast: CastMember[]): CastMember | undefined {
  const target = normalize(name);
  if (!target) return undefined;
  const [first, ...rest] = target.split(' ');
  const last = rest.at(-1);
  let best: { member: CastMember; score: number } | undefined;
  for (const member of cast) {
    const roles = member.character.split('/').map(normalize).filter(Boolean);
    for (const role of roles) {
      let score = 0;
      if (role === target) score = 3;
      else if (role.includes(target) || target.includes(role)) score = 2;
      else {
        const words = role.split(' ');
        if (words[0] === first && (!last || words.includes(last))) score = 1.5;
        else if (words[0] === first && rest.length === 0) score = 1;
      }
      if (score && (!best || score > best.score || (score === best.score && member.episode_count > best.member.episode_count))) {
        best = { member, score };
      }
    }
  }
  return best?.member;
}

/** Loads episode stills for every season in the story, plus the cast. */
export function useStoryMedia(tmdbId: number | null | undefined, story: Story | null | undefined): StoryMedia {
  const seasons = useMemo(() => [...new Set(story?.chapters.map((chapter) => chapter.season) ?? [])], [story]);
  const [episodes, setEpisodes] = useState<Record<number, EpisodeInfo[]>>({});
  const [cast, setCast] = useState<CastMember[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!tmdbId || !story) return;
    let active = true;
    Promise.allSettled([
      ...seasons.map((season) => fetchSeasonEpisodes(tmdbId, season).then((list) => {
        if (active) setEpisodes((current) => ({ ...current, [season]: list }));
      })),
      story.characters.length ? fetchShowCast(tmdbId).then((list) => { if (active) setCast(list); }) : Promise.resolve(),
    ]).then(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [tmdbId, story, seasons]);

  return useMemo(() => {
    const episode = (season: number, number: number) => episodes[season]?.find((item) => item.episode_number === number);
    return {
      episode,
      beatEpisode: (season, beat) => beat.episodes.map((number) => episode(season, number)).find((item) => item?.still_path) ?? episode(season, beat.episodes[0]),
      person: (name) => matchCharacter(name, cast),
      ready: loaded || !tmdbId,
    };
  }, [episodes, cast, loaded, tmdbId]);
}

export function episodeTag(season: number, numbers: number[]): string {
  if (!numbers.length) return `Season ${season}`;
  const sorted = [...numbers].sort((a, b) => a - b);
  const contiguous = sorted.every((number, index) => index === 0 || number === sorted[index - 1] + 1);
  const label = sorted.length === 1 ? `E${sorted[0]}` : contiguous ? `E${sorted[0]}–${sorted.at(-1)}` : sorted.map((number) => `E${number}`).join(', ');
  return `S${season} · ${label}`;
}
