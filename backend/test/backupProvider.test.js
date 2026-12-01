import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupGenerate, backupProvider } from '../providers/backupProvider.js';
import { generateTextWithRetry } from '../providers/geminiRecapProvider.js';

function withEnv(values, run) {
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  return Promise.resolve(run()).finally(() => {
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
}

function stubFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, body: init?.body ? JSON.parse(init.body) : null }); return handler(url, init); };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

const quiet = async (run) => { const { info, warn, error } = console; console.info = console.warn = console.error = () => {}; try { return await run(); } finally { Object.assign(console, { info, warn, error }); } };

test('picks Groq when its key is set, and xAI only when asked or alone', () => withEnv({ GROQ_API_KEY: 'g', XAI_API_KEY: 'x', BACKUP_PROVIDER: undefined, GROQ_MODEL: undefined }, () => {
  assert.equal(backupProvider().id, 'groq');
  assert.equal(backupProvider().model, 'openai/gpt-oss-120b');
  process.env.BACKUP_PROVIDER = 'xai';
  assert.equal(backupProvider().id, 'xai');
  delete process.env.GROQ_API_KEY; delete process.env.XAI_API_KEY;
  assert.equal(backupProvider(), null);
}));

test('sends an OpenAI-style request and returns the text', () => withEnv({ GROQ_API_KEY: 'test-key', XAI_API_KEY: undefined, BACKUP_PROVIDER: undefined }, () => quiet(async () => {
  const fake = stubFetch(async () => new Response(JSON.stringify({ choices: [{ message: { content: ' {"ok":true} ' } }] }), { status: 200 }));
  try {
    assert.equal(await backupGenerate('Respond with JSON', { json: true }), '{"ok":true}');
    assert.match(fake.calls[0].url, /api\.groq\.com\/openai\/v1\/chat\/completions$/);
    assert.deepEqual(fake.calls[0].body.response_format, { type: 'json_object' });
  } finally { fake.restore(); }
})));

test('a backup error keeps its status so it can be handled like Gemini’s', () => withEnv({ GROQ_API_KEY: 'test-key', XAI_API_KEY: undefined }, () => quiet(async () => {
  const fake = stubFetch(async () => new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), { status: 429 }));
  try {
    await assert.rejects(backupGenerate('hi'), (error) => error.status === 429 && /Groq: Rate limit reached/.test(error.message));
  } finally { fake.restore(); }
})));

test('with no Gemini key, recaps go straight to the backup', () => withEnv({ GEMINI_API_KEY: undefined, GROQ_API_KEY: 'test-key', XAI_API_KEY: undefined, RECAP_PROVIDER: undefined }, () => quiet(async () => {
  const fake = stubFetch(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'from groq' } }] }), { status: 200 }));
  try {
    assert.equal(await generateTextWithRetry('prompt', { label: 'test' }), 'from groq');
    assert.equal(fake.calls.length, 1);
  } finally { fake.restore(); }
})));
