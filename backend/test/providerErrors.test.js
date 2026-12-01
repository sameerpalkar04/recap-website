import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeProviderError, providerHint } from '../providers/providerErrors.js';
import { providerError } from '../providers/geminiRecapProvider.js';

test('pulls Google’s reason out of the raw response body', () => {
  const error = Object.assign(new Error('API error occurred: {"httpMeta":{"response":{},"request":{}}}'), {
    statusCode: 400,
    body: JSON.stringify({ error: { code: 400, message: 'models/gemini-x is not found for API version v1beta', status: 'NOT_FOUND' } }),
  });
  assert.equal(describeProviderError(error), '400 models/gemini-x is not found for API version v1beta (NOT_FOUND)');
  assert.match(providerHint(error), /GEMINI_MODEL/);
});

test('never logs an API key', () => {
  // Built at runtime so the file never contains something shaped like a real key (GitHub would flag it).
  const fakeKey = ['AI', 'za', 'Sy', 'X'.repeat(33)].join('');
  const error = Object.assign(new Error(`bad request ?key=${fakeKey}`), { status: 400 });
  assert.doesNotMatch(describeProviderError(error), new RegExp(fakeKey));
});

test('users get a clear message, marked safe to show', () => {
  const original = console.error;
  console.error = () => {};
  try {
    const friendly = providerError(Object.assign(new Error('x'), { status: 400 }));
    assert.equal(friendly.status, 502);
    assert.equal(friendly.expose, true);
    assert.match(friendly.message, /temporarily unavailable/);
    assert.equal(providerError(Object.assign(new Error('x'), { status: 429 })).status, 503);
  } finally {
    console.error = original;
  }
});

test('an invalid key is reported as a key problem, in one readable line', () => {
  const body = { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } };
  const error = Object.assign(new Error(`400 ${JSON.stringify(body)}`), { status: 400 });
  assert.equal(describeProviderError(error), '400 API key not valid. Please pass a valid API key. (API_KEY_INVALID)');
  assert.match(providerHint(error), /GEMINI_API_KEY/);
});

test('busy and quota errors are told apart', async () => {
  const { isBusyError, isDailyQuotaError } = await import('../providers/geminiRecapProvider.js');
  const daily = Object.assign(new Error('429 Quota exceeded … Generate content requests per day limit exceeded on Free Tier'), { status: 429 });
  const overloaded = Object.assign(new Error('503 This model is currently experiencing high demand. (UNAVAILABLE)'), { status: 503 });
  assert.equal(isDailyQuotaError(daily), true);
  assert.equal(isDailyQuotaError(overloaded), false);
  assert.equal(isBusyError(overloaded), true);
  assert.equal(isBusyError(Object.assign(new Error('bad request'), { status: 400 })), false);
});
