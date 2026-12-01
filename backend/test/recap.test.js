import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRecapRequest } from '../routes/recaps.js';
import { buildPrompt, parseStory, storyToText } from '../providers/geminiRecapProvider.js';
import { recapCacheId, remember, singleFlight } from '../cache/recapCache.js';

test('parseRecapRequest accepts a TMDB id without a name', () => {
  const request = parseRecapRequest({ tmdb_id: 1396, season_no: 2, episode_no: 5 });
  assert.deepEqual(request, { tmdbId: 1396, show: '', to: { season: 2, episode: 5 }, from: null, length: 'standard' });
});

test('parseRecapRequest validates catch-up ranges and length', () => {
  assert.throws(() => parseRecapRequest({ show: 'X', season_no: 1, episode_no: 2, from_season: 2, from_episode: 1 }), /before the end/);
  assert.throws(() => parseRecapRequest({ show: 'X', episode_no: 2, length: 'epic' }), /length must be/);
  assert.throws(() => parseRecapRequest({ episode_no: 2 }), /show is required/);
  // Catching up from S1E1 is the same as a full recap.
  assert.equal(parseRecapRequest({ show: 'X', season_no: 2, episode_no: 2, from_season: 1, from_episode: 1 }).from, null);
});

test('cache id depends on show id, range and length, not on spelling', () => {
  const base = { tvmazeId: 169, to: { season: 2, episode: 3 }, from: null, length: 'standard' };
  assert.equal(recapCacheId(base), recapCacheId({ ...base }));
  assert.notEqual(recapCacheId(base), recapCacheId({ ...base, length: 'brief' }));
  assert.notEqual(recapCacheId(base), recapCacheId({ ...base, from: { season: 2, episode: 1 } }));
  assert.notEqual(recapCacheId(base), recapCacheId({ ...base, tvmazeId: 170 }));
});

test('parseStory keeps valid beats and drops episodes outside the range', () => {
  const raw = '```json\n' + JSON.stringify({
    chapters: [
      { season: 2, title: 'Rising Stakes', beats: [{ text: 'Later beat', episodes: [1, 9] }] },
      { season: 1, title: 'Beginnings', beats: [{ text: 'A  teacher\nchanges', episodes: [2, 2, 1] }, { text: '' }] },
    ],
    whereThingsStand: 'Things are tense.',
    characters: [{ name: 'Walter White', role: 'Teacher turned cook' }, { role: 'nameless' }],
  }) + '\n```';
  const story = parseStory(raw, { to: { season: 2, episode: 3 } });
  assert.equal(story.chapters[0].season, 1);
  assert.deepEqual(story.chapters[0].beats, [{ text: 'A teacher changes', episodes: [1, 2] }]);
  assert.deepEqual(story.chapters[1].beats[0].episodes, [1]);
  assert.equal(story.characters.length, 1);
  assert.match(storyToText(story), /^Season 1\n- A teacher changes/);
});

test('parseStory returns null for non-JSON output', () => {
  assert.equal(parseStory('Season 1\n- plain text'), null);
  assert.equal(parseStory('{"chapters": []}'), null);
});

test('buildPrompt scopes catch-up recaps', () => {
  const episodes = [{ season: 2, number: 3, name: 'Ep', summary: 'Stuff happens.' }];
  const prompt = buildPrompt({ showName: 'Show', episodes, to: { season: 2, episode: 3 }, from: { season: 2, episode: 3 }, length: 'brief' });
  assert.match(prompt, /catch-up recap/);
  assert.match(prompt, /E3 — Ep: Stuff happens\./);
  assert.match(prompt, /Respond with JSON only/);
});

test('remember and singleFlight de-duplicate concurrent work without Redis', async () => {
  let loads = 0;
  const load = async () => { loads += 1; await new Promise((r) => setTimeout(r, 20)); return { ok: true }; };
  const [a, b] = await Promise.all([remember('t:1', 60, load), remember('t:1', 60, load)]);
  assert.deepEqual(a, b);
  assert.equal(loads, 1);
  assert.deepEqual(await remember('t:1', 60, load), { ok: true });
  assert.equal(loads, 1);

  let runs = 0;
  const work = async () => { runs += 1; await new Promise((r) => setTimeout(r, 20)); return runs; };
  const results = await Promise.all([1, 2, 3].map(() => singleFlight('k', { check: async () => null, work })));
  assert.deepEqual(results, [1, 1, 1]);
});

test('parseAskRequest validates the question and the episode', async () => {
  const { parseAskRequest } = await import('../routes/recaps.js');
  assert.deepEqual(parseAskRequest({ tmdb_id: 1396, show: 'Breaking Bad', season_no: 2, episode_no: 5, question: '  Who is   Tuco? ' }),
    { tmdbId: 1396, show: 'Breaking Bad', to: { season: 2, episode: 5 }, question: 'Who is Tuco?' });
  assert.throws(() => parseAskRequest({ tmdb_id: 1, season_no: 1, episode_no: 1, question: 'x' }), /Type a question/);
  assert.throws(() => parseAskRequest({ tmdb_id: 1, season_no: 1, episode_no: 1, question: 'a'.repeat(301) }), /up to 300/);
  assert.throws(() => parseAskRequest({ season_no: 1, episode_no: 1, question: 'Who is Tuco?' }), /tmdb_id/);
});

test('the answer prompt only includes episodes it is given and states the spoiler limit', async () => {
  const { buildAnswerPrompt } = await import('../providers/geminiAnswerProvider.js');
  const prompt = buildAnswerPrompt({ showName: 'Show', to: { season: 1, episode: 2 }, question: 'Who is Ann?',
    episodes: [{ season: 1, number: 1, name: 'Pilot', summary: 'Ann arrives.' }, { season: 1, number: 2, name: 'Two', summary: 'Ann leaves.' }] });
  assert.match(prompt, /after Season 1, Episode 2/);
  assert.match(prompt, /E1 — Pilot: Ann arrives\./);
  assert.match(prompt, /Question: """Who is Ann\?"""/);
});

test('a refunded allowance can be used again', async () => {
  const { consumeGenerationAllowance, refundGenerationAllowance } = await import('../cache/recapCache.js');
  const id = `test:refund:${Date.now()}`;
  assert.equal((await consumeGenerationAllowance(id, 1, 60)).allowed, true);
  assert.equal((await consumeGenerationAllowance(id, 1, 60)).allowed, false);
  await refundGenerationAllowance(id); // the denied attempt
  await refundGenerationAllowance(id); // the failed model call
  assert.equal((await consumeGenerationAllowance(id, 1, 60)).allowed, true);
});
