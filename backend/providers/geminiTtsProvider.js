import { GoogleGenAI } from '@google/genai';
import { describeProviderError, publicError } from './providerErrors.js';

/**
 * Natural narration with Gemini's prebuilt TTS voices. Gender picks the voice. The voice model can't
 * be given accent or style directions (see below), so `accent` only affects the browser-voice
 * fallback and the cache key.
 */

export const TTS_MODEL = () => process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts';
export const TTS_MAX_CHARS = 1200;

export const TTS_VOICES = {
  female: { name: 'Sulafat', description: 'warm' },
  male: { name: 'Charon', description: 'informative' },
};

export const TTS_ACCENTS = {
  us: 'an American accent',
  gb: 'a British accent',
  au: 'an Australian accent',
};

const TIMEOUT_MS = 45_000;
let client = null;
let clientKey = '';

function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    const error = new Error('AI narration is not configured.');
    error.status = 503;
    throw error;
  }
  if (!client || clientKey !== process.env.GEMINI_API_KEY) {
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    clientKey = process.env.GEMINI_API_KEY;
  }
  return client;
}

export function ttsEnabled() {
  return Boolean(process.env.GEMINI_API_KEY) && process.env.TTS_PROVIDER !== 'off';
}

/*
 * Only the recap text is sent to the voice model. It reads everything it is given aloud, so style or
 * accent directions in the text get spoken, and it rejects a separate system instruction
 * ("Developer instruction is not enabled for this model"). The voice itself sets the sound.
 */

/** Wraps raw 16-bit little-endian PCM in a WAV container so browsers can play it. */
export function pcmToWav(pcm, { sampleRate = 24_000, channels = 1, bitsPerSample = 16 } = {}) {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE((channels * bitsPerSample) / 8, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Reads the sample rate from a mime type such as "audio/L16;codec=pcm;rate=24000". */
export function sampleRateOf(mimeType) {
  const match = /rate=(\d+)/i.exec(mimeType ?? '');
  return match ? Number(match[1]) : 24_000;
}

export async function synthesizeSpeech({ text, gender, accent }) {
  const ai = getClient();
  const voice = TTS_VOICES[gender] ?? TTS_VOICES.female;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('AI narration took too long.');
      error.status = 504;
      reject(error);
    }, TIMEOUT_MS);
  });

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: TTS_MODEL(),
        contents: [{ role: 'user', parts: [{ text }] }], // the recap only, nothing else
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice.name } } },
        },
      }),
      timeout,
    ]);
    const part = response.candidates?.[0]?.content?.parts?.find((item) => item.inlineData?.data);
    if (!part) throw new Error('Gemini returned no audio');
    const { data, mimeType = '' } = part.inlineData;
    const audio = Buffer.from(data, 'base64');
    // Gemini returns raw PCM; some models may already return a container format.
    if (/wav|mpeg|mp3|ogg|webm/i.test(mimeType)) return { audio, mimeType: mimeType.split(';')[0] };
    return { audio: pcmToWav(audio, { sampleRate: sampleRateOf(mimeType) }), mimeType: 'audio/wav' };
  } catch (error) {
    if (error.status === 504) throw error;
    console.error(`Gemini TTS failed: ${describeProviderError(error)}`);
    throw publicError('AI narration is unavailable right now.', 502);
  } finally {
    clearTimeout(timer);
  }
}
