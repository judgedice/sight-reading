/**
 * A small stand-in for the chord grammar, so the page reader works before src/guitar exists and in tests: a tolerant
 * parser for lead-sheet symbols and a fuzzy matcher over the common ones. The app injects the real parser and matcher
 * (`ChordGrammar`); this one is only the default.
 */
import type { ChordGrammar } from './types.ts';

const ROOT = /^([A-G])([♭♯]?)/;
// Tokens that may follow the root, longest first.
const TOKENS = ['maj', 'min', 'dim', 'aug', 'add', 'sus', 'alt', 'Δ', 'ø', '°', '+', '-', 'M', 'm', '(', ')', ',', '.', '/'];

export interface BasicChord {
  readonly root: string;
  readonly accidental: string;
  readonly rest: string;
  readonly bass: string | null;
}

/** Splits a symbol into root, accidental and suffix, or null when the suffix is not made of known tokens and numbers. */
export function parseBasic(text: string): BasicChord | null {
  const m = ROOT.exec(text);
  if (!m) return null;
  let rest = text.slice(m[0].length);
  let bass: string | null = null;
  const slash = rest.lastIndexOf('/');
  if (slash >= 0 && /^[A-G][♭♯]?$/.test(rest.slice(slash + 1))) {
    bass = rest.slice(slash + 1);
    rest = rest.slice(0, slash);
  }
  let i = 0;
  let depth = 0;
  let digits = 0;
  while (i < rest.length) {
    const c = rest[i]!;
    if (/[0-9]/.test(c)) {
      i++;
      digits++;
      continue;
    }
    if (c === '♭' || c === '♯') {
      // Only before a number: "7♭9", "(♯11)".
      if (!/[0-9]/.test(rest[i + 1] ?? '')) return null;
      i++;
      continue;
    }
    const tok = TOKENS.find((t) => rest.startsWith(t, i));
    if (!tok) return null;
    if (tok === '(') depth++;
    if (tok === ')') depth--;
    if (depth < 0) return null;
    i += tok.length;
  }
  if (depth !== 0 || digits > 8) return null;
  return { root: m[1]!, accidental: m[2]!, rest, bass };
}

const SUFFIXES = [
  '', 'm', '-', '6', '7', 'maj7', 'Δ', 'Δ7', 'M7', 'm7', '-7', 'm6', '-6', '9', 'maj9', 'm9', '-9', '11', '13', 'sus', 'sus4', 'sus2', '7sus', '7sus4',
  'dim', 'dim7', '°', '°7', 'ø', 'ø7', 'm7♭5', '-7♭5', '+', 'aug', '7alt', 'alt', '7♭9', '7♯9', '7♯11', '7♭5', '7♯5', '6/9', 'add9', 'm(maj7)', '-Δ',
];

const ALL: string[] = [];
for (const r of 'ABCDEFG') for (const a of ['', '♭', '♯']) for (const s of SUFFIXES) ALL.push(`${r}${a}${s}`);

/** Edit distance with cheap substitutions for pairs the glyph reader mixes up (7/1, ø/9, Δ/A, 0/o). */
function distance(a: string, b: string): number {
  const cheap = (x: string, y: string): number => {
    if (x === y) return 0;
    const pair = [x, y].sort().join('');
    return ['19', '79', '7Δ', 'AΔ', '9ø', '0ø', '°o', '0°', '-.', '-+', '-m'].includes(pair) ? 0.35 : 1;
  };
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array<number>(n).fill(0)]);
  for (let j = 1; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cheap(a[i - 1]!, b[j - 1]!));
    }
  }
  return dp[m]![n]!;
}

export const basicGrammar: ChordGrammar = {
  parse: (text) => parseBasic(text),
  suggest(text) {
    const t = text.replace(/\.$/, '');
    if (t.length === 0) return [];
    const scored = ALL.map((c) => ({ display: c, score: Math.max(0, 1 - distance(t, c) / Math.max(t.length, c.length, 2)) }));
    return scored
      .filter((s) => s.score >= 0.45)
      .sort((x, y) => y.score - x.score || x.display.length - y.display.length)
      .slice(0, 5);
  },
};
