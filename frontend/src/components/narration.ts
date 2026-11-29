import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { speechText, splitSentences } from './speechText';

/**
 * Story mode narration with two engines:
 * - "ai": natural Gemini voices from /api/tts (cached server-side).
 * - "device": the browser's Web Speech API, free and offline; quality depends
 *   on the voices installed, so we rank them and prefer neural/premium ones.
 * AI is tried first; if it fails, narration falls back to the device voice.
 */

export type VoiceGender = 'female' | 'male';
export type VoiceEngine = 'ai' | 'device';
export type AiStatus = 'checking' | 'ready' | 'unavailable';
export type VoiceAccent = 'us' | 'gb' | 'au';

export const ACCENTS: { id: VoiceAccent; label: string; lang: string }[] = [
  { id: 'us', label: 'American', lang: 'en-US' },
  { id: 'gb', label: 'British', lang: 'en-GB' },
  { id: 'au', label: 'Australian', lang: 'en-AU' },
];

export const DEVICE_SPEECH = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
export const AUDIO_PLAYBACK = typeof window !== 'undefined' && typeof Audio !== 'undefined';
/** Narration needs at least one engine; the AI engine is confirmed at runtime. */
export const NARRATION_SUPPORTED = DEVICE_SPEECH || AUDIO_PLAYBACK;

export const AI_VOICE_NAMES: Record<VoiceGender, string> = { female: 'Sulafat', male: 'Charon' };

/** Each voice has one fixed accent: the female narrator is Australian, the male narrator British. */
export const VOICE_ACCENT: Record<VoiceGender, VoiceAccent> = { female: 'au', male: 'gb' };
export const VOICE_LABELS: Record<VoiceGender, string> = { female: 'Female · Australian', male: 'Male · British' };

let aiConfig: Promise<boolean> | null = null;
let aiFailedThisSession = false;
function checkAi(): Promise<boolean> {
  aiConfig ??= fetch('/api/tts/config').then((response) => response.json()).then((data) => Boolean(data.enabled)).catch(() => false);
  return aiConfig;
}
export const NARRATION_RATES = [0.9, 1, 1.15, 1.3] as const;

// Known voice names by accent and gender across macOS/iOS, Chrome, Edge and Windows.
const KNOWN: Record<VoiceAccent, Record<VoiceGender, string[]>> = {
  us: {
    female: ['Ava', 'Zoe', 'Allison', 'Samantha', 'Susan', 'Nicky', 'Joelle', 'Aria', 'Jenny', 'Michelle', 'Emma', 'Ana', 'Google US English', 'Zira', 'Flo', 'Shelley', 'Sandy', 'Kathy'],
    male: ['Evan', 'Nathan', 'Tom', 'Alex', 'Aaron', 'Guy', 'Christopher', 'Eric', 'Andrew', 'Brian', 'Roger', 'Steffan', 'David', 'Mark', 'Reed', 'Eddy', 'Rocko', 'Ralph', 'Fred'],
  },
  gb: {
    female: ['Serena', 'Kate', 'Stephanie', 'Martha', 'Sonia', 'Libby', 'Maisie', 'Hazel', 'Google UK English Female', 'Flo', 'Shelley', 'Sandy'],
    male: ['Daniel', 'Arthur', 'Oliver', 'Jamie', 'Ryan', 'Thomas', 'Alfie', 'Elliot', 'George', 'Google UK English Male', 'Reed', 'Eddy', 'Rocko'],
  },
  au: {
    female: ['Karen', 'Catherine', 'Matilda', 'Natasha', 'Annette', 'Carly', 'Elsie', 'Freya', 'Joanne', 'Kim', 'Tina', 'Google Australian English'],
    male: ['Lee', 'Gordon', 'William', 'Darren', 'Duncan', 'Ken', 'Neil', 'Tim'],
  },
};

// Novelty and character voices that should never narrate a recap.
const NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|junior|organ|superstar|trinoids|whisper|wobble|zarvox|grandma|grandpa|hysterical|deranged|pipe organ)\b/i;
const QUALITY = [/natural/i, /neural/i, /premium/i, /enhanced/i, /online/i, /google/i];

function baseName(voice: SpeechSynthesisVoice) {
  return voice.name.replace(/^Microsoft\s+/i, '').replace(/\s*\(.*$/, '').replace(/\s+Online.*$/i, '').trim().toLowerCase();
}

function accentOf(voice: SpeechSynthesisVoice): VoiceAccent | null {
  const lang = voice.lang.toLowerCase().replace('_', '-');
  if (lang.startsWith('en-us')) return 'us';
  if (lang.startsWith('en-gb')) return 'gb';
  if (lang.startsWith('en-au')) return 'au';
  return null;
}

function score(voice: SpeechSynthesisVoice, gender: VoiceGender, accent: VoiceAccent): number {
  if (NOVELTY.test(voice.name) || accentOf(voice) !== accent) return -1;
  const names = KNOWN[accent][gender];
  const google = voice.name.toLowerCase();
  const known = names.findIndex((name) => (name.startsWith('Google') ? google.startsWith(name.toLowerCase()) : baseName(voice) === name.toLowerCase()));
  if (known < 0) return -1;
  let points = 100 - known; // earlier in the list = more natural
  QUALITY.forEach((pattern, index) => { if (pattern.test(voice.name)) points += 60 - index * 5; });
  if (!voice.localService) points += 10;
  return points;
}

export function findVoice(voices: SpeechSynthesisVoice[], gender: VoiceGender, accent: VoiceAccent): SpeechSynthesisVoice | null {
  let best: { voice: SpeechSynthesisVoice; points: number } | null = null;
  for (const voice of voices) {
    const points = score(voice, gender, accent);
    if (points > 0 && (!best || points > best.points)) best = { voice, points };
  }
  return best?.voice ?? null;
}

export interface NarrationSettings { engine: VoiceEngine; gender: VoiceGender; rate: number }
type Settings = NarrationSettings;
const STORAGE_KEY = 'afterword:narration';
const DEFAULTS: Settings = { engine: 'ai', gender: 'female', rate: 1 };

export function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }; } catch { return DEFAULTS; }
}

function useVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => (DEVICE_SPEECH ? window.speechSynthesis.getVoices() : []));
  useEffect(() => {
    if (!DEVICE_SPEECH) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  return voices;
}

export function useNarrator() {
  const voices = useVoices();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [aiStatus, setAiStatus] = useState<AiStatus>(aiFailedThisSession ? 'unavailable' : 'checking');
  const [activeEngine, setActiveEngine] = useState<VoiceEngine | null>(null);
  const tokenRef = useRef(0);
  const safetyRef = useRef<number | undefined>(undefined);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const clipsRef = useRef(new Map<string, Promise<string>>());

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
  }, [settings]);

  useEffect(() => {
    if (aiFailedThisSession) return;
    let active = true;
    checkAi().then((enabled) => { if (active) setAiStatus(enabled && AUDIO_PLAYBACK ? 'ready' : 'unavailable'); });
    return () => { active = false; };
  }, []);

  /** Which gender/accent combinations this device can voice. */
  const available = useMemo(() => {
    const map = {} as Record<VoiceAccent, Record<VoiceGender, SpeechSynthesisVoice | null>>;
    for (const { id } of ACCENTS) map[id] = { female: findVoice(voices, 'female', id), male: findVoice(voices, 'male', id) };
    return map;
  }, [voices]);

  const accent = VOICE_ACCENT[settings.gender];
  // Keep the narrator's gender if this device lacks the exact accent; switch gender only as a last resort.
  const otherGender: VoiceGender = settings.gender === 'female' ? 'male' : 'female';
  const voice = available[accent]?.[settings.gender]
    ?? ACCENTS.map(({ id }) => available[id]?.[settings.gender]).find(Boolean)
    ?? available[accent]?.[otherGender]
    ?? ACCENTS.map(({ id }) => available[id]?.[otherGender]).find(Boolean)
    ?? null;

  const useAi = settings.engine === 'ai' && aiStatus !== 'unavailable';

  const stop = useCallback(() => {
    tokenRef.current += 1;
    window.clearTimeout(safetyRef.current);
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) { audioRef.current.onended = null; audioRef.current.onerror = null; audioRef.current.pause(); }
    if (DEVICE_SPEECH) window.speechSynthesis.cancel();
    setActiveEngine(null);
  }, []);

  useEffect(() => {
    const clips = clipsRef.current;
    return () => {
      stop();
      clips.forEach((clip) => clip.then((url) => URL.revokeObjectURL(url)).catch(() => undefined));
      clips.clear();
    };
  }, [stop]);

  const clipKey = useCallback((text: string) => `${settings.gender}|${accent}|${text}`, [settings.gender, accent]);

  /** Fetches (or reuses) the AI audio for `text` as an object URL. */
  const loadClip = useCallback((text: string, signal?: AbortSignal) => {
    const key = clipKey(text);
    const existing = clipsRef.current.get(key);
    if (existing) return existing;
    const request = fetch('/api/tts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, gender: settings.gender, accent }),
      signal,
    }).then(async (response) => {
      if (!response.ok) {
        const error = new Error(`tts ${response.status}`) as Error & { status?: number };
        error.status = response.status;
        throw error;
      }
      return URL.createObjectURL(await response.blob());
    });
    request.catch(() => clipsRef.current.delete(key));
    clipsRef.current.set(key, request);
    return request;
  }, [clipKey, settings.gender, accent]);

  const speakOnDevice = useCallback((text: string, token: number, finish: () => void) => {
    if (!DEVICE_SPEECH) { finish(); return; }
    setActiveEngine('device');
    const queue = splitSentences(text);
    const rate = settings.rate;
    window.clearTimeout(safetyRef.current);
    // Safety net for engines that never fire `end`: keep the story moving.
    const words = text.split(/\s+/).length;
    safetyRef.current = window.setTimeout(finish, ((words / (2.5 * rate)) + queue.length * 0.4 + 5) * 1000);

    const next = (position: number) => {
      if (token !== tokenRef.current) return;
      if (position >= queue.length) { window.setTimeout(finish, 350); return; }
      const utterance = new SpeechSynthesisUtterance(queue[position]);
      if (voice) { utterance.voice = voice; utterance.lang = voice.lang; } else utterance.lang = ACCENTS.find((item) => item.id === accent)!.lang;
      utterance.rate = rate * 0.96; // a touch slower than default reads as more natural
      utterance.pitch = 1;
      utterance.onend = () => window.setTimeout(() => next(position + 1), 180);
      utterance.onerror = (event) => { if (event.error !== 'interrupted' && event.error !== 'canceled') next(position + 1); };
      window.speechSynthesis.speak(utterance);
    };
    // Some browsers drop an utterance queued in the same tick as cancel().
    window.setTimeout(() => next(0), 60);
  }, [voice, settings.rate, accent]);

  /** Speaks `text`, then calls `onDone` once unless stopped or replaced first. */
  const speak = useCallback((raw: string, onDone?: () => void) => {
    stop();
    const token = tokenRef.current;
    const text = speechText(raw);
    let finished = false;
    const finish = () => {
      if (finished || token !== tokenRef.current) return;
      finished = true;
      window.clearTimeout(safetyRef.current);
      setActiveEngine(null);
      onDone?.();
    };

    if (!useAi) { speakOnDevice(text, token, finish); return; }

    setActiveEngine('ai');
    const controller = new AbortController();
    abortRef.current = controller;
    const fallBack = (error?: unknown) => {
      if (token !== tokenRef.current) return;
      // 429 is temporary; anything else means AI voices aren't working here.
      if ((error as { status?: number } | undefined)?.status !== 429) {
        aiFailedThisSession = true;
        setAiStatus('unavailable');
      }
      speakOnDevice(text, token, finish);
    };

    loadClip(text, controller.signal).then((url) => {
      if (token !== tokenRef.current) return;
      const audio = audioRef.current ?? new Audio();
      audioRef.current = audio;
      audio.src = url;
      audio.playbackRate = settings.rate;
      audio.onended = () => window.setTimeout(finish, 250);
      audio.onerror = () => fallBack();
      audio.play().catch(fallBack);
    }).catch((error: unknown) => {
      if ((error as Error).name === 'AbortError') return;
      fallBack(error);
    });
  }, [stop, useAi, loadClip, speakOnDevice, settings.rate]);

  /** Starts loading the AI audio for upcoming text so slides flow without gaps. */
  const prefetch = useCallback((raw: string) => {
    if (useAi) loadClip(speechText(raw)).catch(() => undefined);
  }, [useAi, loadClip]);

  const update = useCallback((patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch })), []);

  return {
    speak,
    stop,
    prefetch,
    settings,
    update,
    available,
    aiStatus,
    activeEngine,
    usingAi: useAi,
    voiceName: useAi ? `${AI_VOICE_NAMES[settings.gender]} (AI)` : voice?.name ?? null,
  };
}

/** Saves narration preferences (used by the Settings page). */
export function saveNarrationSettings(patch: Partial<NarrationSettings>): NarrationSettings {
  const next = { ...loadSettings(), ...patch };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  return next;
}
