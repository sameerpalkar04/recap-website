import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTtsPrompt, pcmToWav, sampleRateOf } from '../providers/geminiTtsProvider.js';
import { parseTtsRequest } from '../routes/tts.js';

test('pcmToWav writes a valid 16-bit mono WAV header', () => {
  const pcm = Buffer.alloc(48_000); // one second at 24 kHz, 16-bit mono
  const wav = pcmToWav(pcm, { sampleRate: 24_000 });
  assert.equal(wav.length, 44 + pcm.length);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(4), 36 + pcm.length);
  assert.equal(wav.readUInt16LE(20), 1); // PCM
  assert.equal(wav.readUInt16LE(22), 1); // mono
  assert.equal(wav.readUInt32LE(24), 24_000);
  assert.equal(wav.readUInt32LE(28), 48_000); // byte rate
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), pcm.length);
});

test('sampleRateOf reads Gemini PCM mime types', () => {
  assert.equal(sampleRateOf('audio/L16;codec=pcm;rate=24000'), 24_000);
  assert.equal(sampleRateOf('audio/L16;rate=16000'), 16_000);
  assert.equal(sampleRateOf(undefined), 24_000);
});

test('parseTtsRequest validates text, gender and accent', () => {
  assert.deepEqual(parseTtsRequest({ text: '  Hello\n there ' }), { text: 'Hello there', gender: 'female', accent: 'us' });
  assert.deepEqual(parseTtsRequest({ text: 'Hi', gender: 'male', accent: 'gb' }), { text: 'Hi', gender: 'male', accent: 'gb' });
  assert.throws(() => parseTtsRequest({ text: '' }), /text is required/);
  assert.throws(() => parseTtsRequest({ text: 'x'.repeat(1201) }), /1200 characters/);
  assert.throws(() => parseTtsRequest({ text: 'Hi', gender: 'robot' }), /gender/);
  assert.throws(() => parseTtsRequest({ text: 'Hi', accent: 'fr' }), /accent/);
});

test('buildTtsPrompt asks for the chosen accent and keeps the text verbatim', () => {
  const prompt = buildTtsPrompt('Ross and Rachel argue.', 'au');
  assert.match(prompt, /Australian accent/);
  assert.match(prompt, /Ross and Rachel argue\.$/);
  assert.match(buildTtsPrompt('x', 'gb'), /British/);
});
