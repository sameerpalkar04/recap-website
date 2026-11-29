import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Headphones, MapPin, Pause, Play, Volume2, X } from 'lucide-react';
import type { Recap, StoryBeat, StoryChapter } from '../api/recaps';
import { rangeLabel } from '../api/recaps';
import type { ShowDetails } from '../api/tmdb';
import { getBackdropUrl, getProfileUrl, getStillUrl } from '../api/tmdb';
import type { StoryMedia } from './storyMedia';
import { episodeTag } from './storyMedia';
import { NARRATION_SUPPORTED, useNarrator } from './narration';
import VoiceSettings from './VoiceSettings';

type Slide =
  | { kind: 'intro' }
  | { kind: 'chapter'; chapter: StoryChapter; index: number }
  | { kind: 'beat'; chapter: StoryChapter; beat: StoryBeat; position: number; total: number }
  | { kind: 'characters' }
  | { kind: 'stand' };

const AUTOPLAY_MS = 7000;

interface Props {
  recap: Recap;
  show?: ShowDetails;
  media: StoryMedia;
  onClose: () => void;
}

export default function StoryMode({ recap, show, media, onClose }: Props) {
  const story = recap.story!;
  const slides = useMemo<Slide[]>(() => {
    const list: Slide[] = [{ kind: 'intro' }];
    story.chapters.forEach((chapter, index) => {
      list.push({ kind: 'chapter', chapter, index });
      chapter.beats.forEach((beat, position) => list.push({ kind: 'beat', chapter, beat, position, total: chapter.beats.length }));
    });
    if (story.characters.length) list.push({ kind: 'characters' });
    if (story.whereThingsStand) list.push({ kind: 'stand' });
    return list;
  }, [story]);

  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [narrating, setNarrating] = useState(false);
  const narrator = useNarrator();
  const dialogRef = useRef<HTMLDivElement>(null);
  const last = slides.length - 1;
  const go = useCallback((delta: number) => setIndex((value) => Math.min(last, Math.max(0, value + delta))), [last]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => { document.body.style.overflow = previousOverflow; previousFocus?.focus(); };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowRight' || event.key === ' ') { event.preventDefault(); go(1); }
      else if (event.key === 'ArrowLeft') go(-1);
      else if (event.key.toLowerCase() === 'p') { setNarrating(false); setPlaying((value) => !value); }
      else if (event.key.toLowerCase() === 'v' && NARRATION_SUPPORTED) { setPlaying(false); setNarrating((value) => !value); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose]);

  const narrationFor = useCallback((current: Slide): string => {
    switch (current.kind) {
      case 'intro':
        return `Previously on ${recap.show}. ${recap.fromSeason ? `Catching up from season ${recap.fromSeason}, episode ${recap.fromEpisode}, to season ${recap.seasonNo}, episode ${recap.episodeNo}.` : `The story so far, through season ${recap.seasonNo}, episode ${recap.episodeNo}.`}`;
      case 'chapter':
        // "Season 2. The lie grows harder to keep." Skip a title that already starts with the season.
        return `Season ${current.chapter.season}. ${current.chapter.title.replace(/^season\s+\d+\s*[:.\-–—]?\s*/i, '')}.`;
      case 'beat':
        // Read only the story; episode numbers stay on screen so narration flows like an audiobook.
        return current.beat.text;
      case 'characters':
        return `Who's who. ${story.characters.map((character) => `${character.name}. ${character.role}`).join(' ')}`;
      case 'stand':
        return `Where things stand. ${story.whereThingsStand} And that brings you up to date.`;
    }
  }, [recap, story]);

  // Audiobook mode: read the slide aloud, then turn the page.
  const { speak, stop } = narrator;
  useEffect(() => {
    if (!narrating) { stop(); return; }
    speak(narrationFor(slides[index]), () => {
      if (index < last) go(1);
      else setNarrating(false);
    });
  }, [narrating, index, slides, last, go, speak, stop, narrationFor]);

  useEffect(() => () => stop(), [stop]);

  // Load the next slide's AI audio while this one plays, so pages turn without a gap.
  const { prefetch } = narrator;
  useEffect(() => {
    if (narrating && index < last) prefetch(narrationFor(slides[index + 1]));
  }, [narrating, index, last, slides, prefetch, narrationFor]);

  function toggleNarration() {
    setPlaying(false);
    setNarrating((value) => !value);
  }

  function toggleAutoplay() {
    setNarrating(false);
    setPlaying((value) => !value);
  }

  useEffect(() => {
    if (!playing) return;
    if (index >= last) { setPlaying(false); return; }
    const timer = window.setTimeout(() => go(1), AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [playing, index, last, go]);

  const slide = slides[index];
  const showBackdrop = getBackdropUrl(show?.backdrop_path, 'original');

  function backgroundFor(current: Slide): string | null {
    if (current.kind === 'beat') return getStillUrl(media.beatEpisode(current.chapter.season, current.beat)?.still_path, 'original') ?? showBackdrop;
    if (current.kind === 'chapter') {
      const firstBeat = current.chapter.beats[0];
      return getStillUrl(firstBeat && media.beatEpisode(current.chapter.season, firstBeat)?.still_path, 'original') ?? showBackdrop;
    }
    if (current.kind === 'stand') {
      const lastChapter = story.chapters.at(-1);
      const lastBeat = lastChapter?.beats.at(-1);
      return getStillUrl(lastChapter && lastBeat && media.beatEpisode(lastChapter.season, lastBeat)?.still_path, 'original') ?? showBackdrop;
    }
    return showBackdrop;
  }

  // Preload the next background so transitions don't flash.
  useEffect(() => {
    const next = slides[index + 1];
    const url = next && backgroundFor(next);
    if (url) { const image = new Image(); image.src = url; }
  });

  const background = backgroundFor(slide);

  return createPortal(
    <div className="story-mode" role="dialog" aria-modal="true" aria-label={`${recap.show} story mode`} ref={dialogRef} tabIndex={-1}>
      <div className="story-mode-bg" aria-hidden="true">
        {background && <img key={background} src={background} alt="" />}
      </div>
      <div className="story-mode-scrim" aria-hidden="true" />

      <div className="story-mode-top">
        <div className="story-progress" aria-hidden="true">
          {slides.map((_, slideIndex) => (
            <span key={slideIndex} className={`${slideIndex < index ? 'done' : slideIndex === index ? 'current' : ''} ${slideIndex === index && narrating ? 'speaking' : ''}`}>
              <i style={slideIndex === index && playing ? { animationDuration: `${AUTOPLAY_MS}ms` } : undefined} className={slideIndex === index && playing ? 'running' : ''} />
            </span>
          ))}
        </div>
        <div className="story-mode-bar">
          <span className="story-mode-show">{recap.show} <span className="muted">· {rangeLabel(recap)}</span></span>
          <div className="story-mode-controls">
            {NARRATION_SUPPORTED && (
              <VoiceSettings narrator={narrator} narrating={narrating} previewText={`Previously on ${recap.show}. Here's everything you need to know before the next episode.`} />
            )}
            {NARRATION_SUPPORTED && (
              <button
                type="button"
                className={`story-pill ${narrating ? 'active' : ''}`}
                onClick={toggleNarration}
                aria-pressed={narrating}
                aria-label={narrating ? 'Stop narration' : 'Listen: read the story aloud'}
                title="Read aloud (V)"
              >
                {narrating ? <><span className="voice-bars" aria-hidden="true"><i /><i /><i /><i /></span> Stop</> : <><Volume2 size={16} /> Listen</>}
              </button>
            )}
            <button type="button" className="icon-button icon-button-glass" onClick={toggleAutoplay} aria-label={playing ? 'Pause autoplay' : 'Start silent autoplay'} title="Silent autoplay (P)">
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button type="button" className="icon-button icon-button-glass" onClick={onClose} aria-label="Close story mode"><X size={20} /></button>
          </div>
        </div>
      </div>

      <button type="button" className="story-hit story-hit-prev" aria-label="Previous" onClick={() => go(-1)} disabled={index === 0} />
      <button type="button" className="story-hit story-hit-next" aria-label="Next" onClick={() => go(1)} disabled={index === last} />

      <div className="story-mode-stage" key={index} aria-live="polite">
        {slide.kind === 'intro' && (
          <div className="slide slide-intro">
            <span className="slide-kicker">Previously on</span>
            <h2>{recap.show}</h2>
            <p>{recap.fromSeason ? `Catching up on ${rangeLabel(recap)}` : `The story through Season ${recap.seasonNo}, Episode ${recap.episodeNo}`}</p>
            <div className="slide-intro-actions">
              {NARRATION_SUPPORTED && !narrating && (
                <button type="button" className="button button-primary" onClick={toggleNarration}><Headphones size={16} /> Listen to the story</button>
              )}
              <span className="slide-hint">{narrating ? 'Narrating… press V to stop' : 'or press → to read at your own pace'}</span>
            </div>
          </div>
        )}
        {slide.kind === 'chapter' && (
          <div className="slide slide-chapter">
            <span className="slide-kicker">Chapter {slide.index + 1} · Season {slide.chapter.season}</span>
            <h2>{slide.chapter.title}</h2>
          </div>
        )}
        {slide.kind === 'beat' && (() => {
          const episode = media.beatEpisode(slide.chapter.season, slide.beat);
          return (
            <div className="slide slide-beat">
              <span className="slide-kicker">
                {episodeTag(slide.chapter.season, slide.beat.episodes)}
                {episode?.name && slide.beat.episodes.length === 1 ? ` · ${episode.name}` : ''}
              </span>
              <p className="slide-text">{slide.beat.text}</p>
              <span className="slide-count">{slide.chapter.title} · {slide.position + 1} of {slide.total}</span>
            </div>
          );
        })()}
        {slide.kind === 'characters' && (
          <div className="slide slide-characters">
            <span className="slide-kicker">Who’s who</span>
            <div className="slide-cast">
              {story.characters.map((character) => {
                const person = media.person(character.name);
                const photo = getProfileUrl(person?.profile_path);
                return (
                  <div className="slide-person" key={character.name}>
                    {photo ? <img src={photo} alt="" /> : <span className="character-initial">{character.name.charAt(0)}</span>}
                    <strong>{character.name}</strong>
                    <p>{character.role}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {slide.kind === 'stand' && (
          <div className="slide slide-stand">
            <span className="slide-kicker"><MapPin size={14} /> Where things stand</span>
            <p className="slide-text">{story.whereThingsStand}</p>
            <button type="button" className="button button-primary" onClick={onClose}>
              {recap.episodeNo ? `Ready for what comes after S${recap.seasonNo} E${recap.episodeNo}` : 'Done'}
            </button>
          </div>
        )}
      </div>

      <div className="story-mode-nav">
        <button type="button" className="icon-button icon-button-glass" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous"><ChevronLeft size={22} /></button>
        <span className="story-mode-counter">{index + 1} / {slides.length}</span>
        <button type="button" className="icon-button icon-button-glass" onClick={() => go(1)} disabled={index === last} aria-label="Next"><ChevronRight size={22} /></button>
      </div>
    </div>,
    document.body,
  );
}
