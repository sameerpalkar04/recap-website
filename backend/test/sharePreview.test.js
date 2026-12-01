import { test } from 'node:test';
import assert from 'node:assert/strict';
import { injectPreview, previewFor } from '../routes/sharePreview.js';

const shell = '<!doctype html><html><head><meta name="description" content="Old" /><title>Afterword · TV recaps</title></head><body><div id="root"></div></body></html>';
const recap = { show: 'Breaking Bad', seasonNo: 2, episodeNo: 5, fromSeason: null, fromEpisode: null, sharedBy: 'Sameer', summary: 'Walt does something secret.' };

test('preview names the show and episode but never the plot', () => {
  const preview = previewFor(recap, { backdrop_path: '/b.jpg', poster_path: '/p.jpg' }, 'https://x.test/r/1');
  assert.equal(preview.title, 'Breaking Bad recap · up to S2 E5');
  assert.match(preview.description, /up to Season 2, Episode 5\. Shared by Sameer/);
  assert.doesNotMatch(preview.description, /secret/);
  assert.equal(preview.image, 'https://image.tmdb.org/t/p/w1280/b.jpg');
});

test('preview tags are added to the app page and escaped', () => {
  const html = injectPreview(shell, previewFor({ ...recap, show: 'Tom & "Jerry" <b>' }, null, 'https://x.test/r/1'));
  assert.match(html, /<title>Tom &amp; &quot;Jerry&quot; &lt;b&gt; recap · up to S2 E5 · Afterword<\/title>/);
  assert.match(html, /<meta property="og:title" content="Tom &amp; &quot;Jerry&quot; &lt;b&gt; recap/);
  assert.match(html, /<meta name="twitter:card" content="summary" \/>/);
  assert.doesNotMatch(html, /og:image/);
  assert.match(html, /<div id="root"><\/div>/);
  assert.equal((html.match(/name="description"/g) ?? []).length, 1);
});

test('default preview tags in the app page are replaced, not duplicated', () => {
  const withDefaults = shell.replace('</head>', '<meta property="og:title" content="Default" />\n<meta name="twitter:card" content="summary_large_image" />\n</head>');
  const html = injectPreview(withDefaults, previewFor(recap, null, 'https://x.test/r/1'));
  assert.equal((html.match(/property="og:title"/g) ?? []).length, 1);
  assert.equal((html.match(/name="twitter:card"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /content="Default"/);
});
