/**
 * Rewrites recap text so text-to-speech engines pronounce it naturally:
 * expands abbreviations, turns symbols into words, and smooths punctuation
 * that makes voices stumble or pause in the wrong place.
 */

const ABBREVIATIONS: [RegExp, string][] = [
  [/\bMr\.(?=\s)/g, 'Mister'],
  [/\bMrs\.(?=\s)/g, 'Missus'],
  [/\bMs\.(?=\s)/g, 'Miz'],
  [/\bDr\.(?=\s)/g, 'Doctor'],
  [/\bProf\.(?=\s)/g, 'Professor'],
  [/\bSt\.(?=\s+[A-Z])/g, 'Saint'],
  [/\bJr\./g, 'Junior'],
  [/\bSr\./g, 'Senior'],
  [/\bvs?\.(?=\s)/gi, 'versus'],
  [/\betc\./gi, 'et cetera'],
  [/\be\.g\.,?/gi, 'for example,'],
  [/\bi\.e\.,?/gi, 'that is,'],
  [/\bU\.S\.A?\.?/g, 'U S'],
  [/\bU\.K\./g, 'U K'],
  [/\bNo\.(?=\s*\d)/g, 'number'],
  [/\bapprox\./gi, 'approximately'],
];

export function speechText(input: string): string {
  let text = input
    .normalize('NFKC')
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/…/g, '...')
    .replace(/\[|\]/g, '');

  for (const [pattern, replacement] of ABBREVIATIONS) text = text.replace(pattern, replacement);

  text = text
    // Episode shorthand that may appear in recap text.
    .replace(/\bS(\d{1,2})\s*E(\d{1,3})\b/gi, 'season $1, episode $2')
    .replace(/\bS(\d{1,2})\b/g, 'season $1')
    .replace(/\bE(\d{1,3})\b/g, 'episode $1')
    // Ranges and symbols.
    .replace(/(\d)\s*[–—-]\s*(\d)/g, '$1 to $2')
    .replace(/\s*(?:[–—]|--+)\s*/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/(\w)\s*\/\s*(\w)/g, '$1 or $2')
    .replace(/\s*\+\s*/g, ' plus ')
    .replace(/#(\d+)/g, 'number $1')
    .replace(/(\d+)\s*%/g, '$1 percent')
    .replace(/\$(\d[\d,]*(?:\.\d+)?)\s*(million|billion|thousand)?/gi, (_, amount: string, scale?: string) => `${amount}${scale ? ` ${scale}` : ''} dollars`)
    // Parentheses read as a natural aside.
    .replace(/\s*\(([^)]*)\)\s*/g, (_, inner: string) => (inner.trim() ? `, ${inner.trim()}, ` : ' '))
    .replace(/["*_~`]/g, '')
    // Tidy the punctuation left behind.
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])(?=[^\s\d])/g, '$1 ')
    .replace(/,\s*([.;:!?])/g, '$1')
    .replace(/,(\s*,)+/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}

/** Splits into sentences without breaking on decimals or leftover initials. */
export function splitSentences(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  const tokens = text.split(/(?<=[.!?])\s+/);
  for (const token of tokens) {
    current = current ? `${current} ${token}` : token;
    // "J." or "A." at the end is almost always an initial, not a sentence end.
    if (/\b[A-Z]\.$/.test(current)) continue;
    parts.push(current.trim());
    current = '';
  }
  if (current.trim()) parts.push(current.trim());
  return parts.filter(Boolean);
}
