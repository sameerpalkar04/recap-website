/**
 * Typo-tolerant title matching for show search.
 * scoreTitle(query, title) returns 0..1: 1 is an exact match, ~0.85+ is a close typo or
 * a prefix of the title (someone still typing), below ~0.6 is unrelated.
 */

const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'at', 'for']);
// Common shorthand people type in place of a word.
const SHORTHAND = new Map([['n', 'and'], ['nd', 'and'], ['ur', 'your'], ['u', 'you'], ['vs', 'versus'], ['mr', 'mister'], ['mrs', 'missus'], ['dr', 'doctor'], ['st', 'saint']]);

export function tokenize(value) {
  const words = String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => SHORTHAND.get(word) ?? word);
  // "The Office" and "Office" are the same search.
  return words.length > 1 && words[0] === 'the' ? words.slice(1) : words;
}

/** Optimal string alignment distance: edits, where swapping two neighbouring letters counts as one. */
export function editDistance(left, right) {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  let twoBack = null;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost);
      if (twoBack && row > 1 && column > 1 && left[row - 1] === right[column - 2] && left[row - 2] === right[column - 1]) {
        current[column] = Math.min(current[column], twoBack[column - 2] + 1);
      }
    }
    twoBack = previous;
    previous = current;
  }
  return previous[right.length];
}

const ratio = (distance, length) => Math.max(0, 1 - distance / length);

/** How well one typed word matches one title word. */
function wordScore(typed, word) {
  if (typed === word) return 1;
  // Still typing: "brea" → "breaking".
  if (word.startsWith(typed) && typed.length >= 2) return 0.82 + 0.18 * (typed.length / word.length);
  if (typed.length <= 2 || word.length <= 2) return 0; // too short to guess at
  const whole = ratio(editDistance(typed, word), Math.max(typed.length, word.length));
  // Typo while still typing: "braek" → "breaking".
  const prefix = typed.length >= 4 && word.length > typed.length
    ? 0.85 * ratio(editDistance(typed, word.slice(0, typed.length)), typed.length)
    : 0;
  return Math.max(whole, prefix);
}

export function scoreTitle(query, title) {
  const typed = tokenize(query);
  const words = tokenize(title);
  if (!typed.length || !words.length) return 0;

  const typedJoined = typed.join('');
  const titleJoined = words.join('');
  if (typedJoined === titleJoined) return 1;

  // Spacing mistakes and prefixes: "breakingbad", "strangerthi".
  let joined = 0;
  if (titleJoined.startsWith(typedJoined) && typedJoined.length >= 3) joined = 0.88 + 0.1 * (typedJoined.length / titleJoined.length);
  else if (Math.max(typedJoined.length, titleJoined.length) <= 40) joined = ratio(editDistance(typedJoined, titleJoined), Math.max(typedJoined.length, titleJoined.length));

  // Word by word, so word order and extra words matter less.
  let weighted = 0;
  let totalWeight = 0;
  const matchedTitleWords = new Set();
  typed.forEach((typedWord, typedIndex) => {
    // Only the last typed word can be a half-typed prefix.
    const isLast = typedIndex === typed.length - 1;
    let best = 0;
    let bestIndex = -1;
    words.forEach((word, index) => {
      let score = wordScore(typedWord, word);
      if (!isLast && score < 1 && word.startsWith(typedWord)) score = Math.min(score, ratio(word.length - typedWord.length, word.length));
      if (score > best) { best = score; bestIndex = index; }
    });
    if (best >= 0.7) matchedTitleWords.add(bestIndex);
    const weight = STOP_WORDS.has(typedWord) ? 0.3 : 1;
    weighted += best * weight;
    totalWeight += weight;
  });
  const meaningfulTitleWords = words.filter((word) => !STOP_WORDS.has(word)).length || words.length;
  const coverage = [...matchedTitleWords].filter((index) => !STOP_WORDS.has(words[index]) || meaningfulTitleWords === words.length).length / meaningfulTitleWords;
  const byWords = (weighted / totalWeight) * 0.75 + Math.min(1, coverage) * 0.25;

  // Initials: "got" → Game of Thrones, "himym" → How I Met Your Mother.
  const rawWords = String(title).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const initials = typed.length === 1 && typedJoined.length >= 2 && typedJoined.length <= 6 && rawWords.length >= 2 && rawWords.map((word) => word[0]).join('') === typedJoined ? 0.95 : 0;

  return Math.min(0.99, Math.max(joined, byWords, initials));
}

/** 0..1 from how many people have rated the show, so well-known shows win close calls. */
export function popularityScore(show) {
  return Math.min(1, Math.log10(1 + (show.vote_count ?? 0)) / 4);
}

// Original titles help for romanised names ("Shingeki no Kyojin"), but a title in another script would be
// reduced to its few Latin fragments ("ユーリ!!! on ICE" → "on ice") and match by accident.
function usableOriginalName(show) {
  return Boolean(show.original_name) && show.original_name !== show.name && !/[^\u0000-\u024f\u1e00-\u1eff\s]/u.test(show.original_name.replace(/[!-~\u2018-\u201f]/g, ''));
}

export function rankShows(query, shows, { minimumScore = 0 } = {}) {
  return shows
    .map((show, index) => {
      const text = Math.max(scoreTitle(query, show.name), usableOriginalName(show) ? scoreTitle(query, show.original_name) * 0.95 : 0);
      return { show, index, text, score: text * 0.85 + popularityScore(show) * 0.15 };
    })
    .filter((entry) => entry.text >= minimumScore)
    .sort((left, right) => right.score - left.score || left.index - right.index);
}
