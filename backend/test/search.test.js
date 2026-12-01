import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editDistance, rankShows, scoreTitle } from '../services/fuzzyMatch.js';

const show = (name, vote_count = 1000, id = name.length) => ({ id, name, vote_count });

test('editDistance counts a swap of neighbouring letters as one edit', () => {
  assert.equal(editDistance('freinds', 'friends'), 1);
  assert.equal(editDistance('kitten', 'sitting'), 3);
});

test('typos, missing letters and spacing still match the right title', () => {
  const cases = [
    ['freinds', 'Friends'], ['wednsday', 'Wednesday'], ['atack on titn', 'Attack on Titan'],
    ['strnger things', 'Stranger Things'], ['breakingbad', 'Breaking Bad'], ['the ofice', 'The Office'],
    ['rick n morty', 'Rick and Morty'], ['how i met ur mother', 'How I Met Your Mother'], ['brea', 'Breaking Bad'],
  ];
  for (const [query, title] of cases) assert.ok(scoreTitle(query, title) >= 0.8, `${query} → ${title}: ${scoreTitle(query, title)}`);
});

test('initials match multi-word titles', () => {
  assert.ok(scoreTitle('got', 'Game of Thrones') >= 0.9);
  assert.ok(scoreTitle('himym', 'How I Met Your Mother') >= 0.9);
});

test('unrelated titles score low', () => {
  assert.ok(scoreTitle('the ofice', 'The Lord of the Rings: The Rings of Power') < 0.6);
  assert.ok(scoreTitle('friends', 'Grey\'s Anatomy') < 0.5);
});

test('a well-known show beats an obscure exact-spelling match for a common typo', () => {
  const ranked = rankShows('sucession', [show('Sucession', 2, 1), show('Succession', 2500, 2)]);
  assert.equal(ranked[0].show.name, 'Succession');
});

test('the closest title wins among similar shows', () => {
  const ranked = rankShows('the boyz', [show('MAKING THE STAR : DSP BOYZ', 3, 1), show('The Boys', 11000, 2)]);
  assert.equal(ranked[0].show.name, 'The Boys');
});

test('original titles in another script do not cause accidental matches', () => {
  const ranked = rankShows('the ofice', [{ id: 1, name: 'Yuri!!! on Ice', original_name: 'ユーリ!!! on ICE', vote_count: 700 }, { id: 2, name: 'The Office', original_name: 'The Office', vote_count: 5800 }], { minimumScore: 0.62 });
  assert.deepEqual(ranked.map((entry) => entry.show.name), ['The Office']);
});

test('romanised original titles still match', () => {
  const ranked = rankShows('shingeki no kyojin', [{ id: 1, name: 'Attack on Titan', original_name: 'Shingeki no Kyojin', vote_count: 7000 }], { minimumScore: 0.8 });
  assert.equal(ranked.length, 1);
});
