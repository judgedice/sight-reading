/**
 * Fuzzy chord-symbol matcher for misread text (OCR of a lead sheet, typos).
 *
 * `rankChordSymbols(garbled)` compares the text with every spelling in a vocabulary of lead-sheet chords: 17 root
 * spellings times the suffixes in SUGGEST_SUFFIXES, each written in the plain style, the jazz style and its common
 * aliases (about 2,500 strings). Both sides are first folded with `normaliseChordText` (whitespace removed, ♭ to b,
 * any triangle to Δ, any dash to -).
 *
 * Scoring. The cost of a candidate is a weighted edit distance from the garbled text to the candidate's spelling, plus
 * a small prior. Lower is better; 0 is an exact match. Edit operations:
 *   0     same character
 *   0.1   same letter in the other case (0.6 between "m" and "M", which mean different chords)
 *   0.2 to 0.5  a known misreading, from CONFUSIONS: the glyph on the page and what a reader makes of it, for example
 *         ♭ read as "S", "B", "6" or "h"; Δ read as "A" or "4"; ° read as "o", "0" or the pair "C)"; ø read as "0" or "@";
 *         "-" read as "_" or "."; "7" read as "T" or "1". Multi-character entries are matched as a unit.
 *   0.25  dropping a punctuation mark from the garbled text (stray dots, quotes, brackets)
 *   1     any other substitution, dropping any other garbled character, or supplying a character the text lacks
 * Prior: +0.15 for the rarer suffixes (those not marked common in SUGGEST_SUFFIXES) and +0.1 for the roots D#, G# and A#,
 * so that at equal distance the everyday chord wins.
 *
 * Text that the strict parser reads as it stands is returned first, at cost 0. Text with a "/" is also tried as a slash
 * chord: the part before the last "/" is matched as above and the part after it against the 17 roots.
 * Ties are broken by vocabulary order, so the ranking is deterministic.
 */
import { formatChordSymbol, normaliseChordText, parseChordSymbol } from './symbol.ts';
import type { ParsedChord } from './types.ts';

export interface ChordSuggestion {
  chord: ParsedChord;
  /** Weighted edit distance plus prior; 0 for text the parser accepts as written. */
  cost: number;
  /** The vocabulary spelling that matched best (folded form). */
  matched: string;
}

export const SUGGEST_ROOTS: readonly string[] = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];
const RARE_ROOTS: readonly string[] = ['D#', 'G#', 'A#'];

interface SuffixEntry {
  /** Plain-style suffix. */
  suffix: string;
  common: boolean;
  /** Other spellings seen on sheets. */
  aliases?: readonly string[];
}

const s = (suffix: string, common: boolean, aliases?: readonly string[]): SuffixEntry => (aliases ? { suffix, common, aliases } : { suffix, common });

export const SUGGEST_SUFFIXES: readonly SuffixEntry[] = [
  s('', true),
  s('m', true, ['mi', 'min']),
  s('7', true),
  s('maj7', true, ['Δ7', 'M7', 'ma7', 'maj']),
  s('m7', true, ['mi7', 'min7']),
  s('m7b5', true, ['ø7', '-7b5']),
  s('dim', true, ['o']),
  s('dim7', true, ['o7']),
  s('6', true),
  s('m6', true),
  s('9', true),
  s('13', true),
  s('sus', true, ['sus4']),
  s('7sus', true, ['7sus4']),
  s('7alt', true, ['7alt.', 'alt', 'alt.']),
  s('7b9', true),
  s('7#9', true),
  s('maj9', true),
  s('m9', true),
  s('6/9', false, ['69']),
  s('m6/9', false),
  s('maj7#11', false),
  s('maj13', false),
  s('m11', false),
  s('mMaj7', false, ['m(maj7)']),
  s('11', false),
  s('9sus', false),
  s('13sus', false),
  s('sus2', false),
  s('add9', false),
  s('madd9', false),
  s('7b5', false),
  s('7#5', false, ['+7', 'aug7']),
  s('7#11', false),
  s('7b13', false),
  s('9#11', false),
  s('13b9', false),
  s('13#11', false),
  s('7b9b13', false),
  s('7#9b13', false),
  s('7#9#5', false),
  s('7b9#11', false),
  s('m9b5', false),
  s('aug', false, ['+']),
];

/** What is printed, and what it is misread as. Keys are in folded form (♭ is "b", ♯ is "#"). */
export const CONFUSIONS: readonly { printed: string; readAs: readonly string[]; cost: number }[] = [
  { printed: 'b', readAs: ['S', 's', '6', 'h', 'L', 'k', '5', 'p', 'l', '|', '!', 'D', 'P'], cost: 0.3 },
  { printed: '#', readAs: ['H', '4', 'f', '+', 't', '*', 'tt', 'ff', 'it', '%'], cost: 0.3 },
  { printed: 'Δ', readAs: ['A', 'a', '4', '/\\', 'L\\'], cost: 0.25 },
  { printed: 'Δ', readAs: ['D', 'Z', 'O', '&'], cost: 0.5 },
  { printed: 'ø', readAs: ['0', 'o', 'O', '@', 'Q', '%', 'g', 'e', '6', '0/', 'o/', 'O/', 'p', '$'], cost: 0.3 },
  { printed: '°', readAs: ['o', 'O', '0', '*', '"', "'", 'c', 'C)', '()', 'C', 'Q', '(', ')'], cost: 0.3 },
  { printed: '-', readAs: ['_', '~', '=', '.', ',', '--', '__'], cost: 0.2 },
  { printed: '7', readAs: ['T', '1', '?', 'Z', 'z', '/', '>', ']', 'I'], cost: 0.35 },
  { printed: '9', readAs: ['g', 'q', 'Q'], cost: 0.35 },
  { printed: '6', readAs: ['G', 'b'], cost: 0.35 },
  { printed: '1', readAs: ['l', 'I', '|', 'i', '!'], cost: 0.3 },
  { printed: '3', readAs: ['B', '8'], cost: 0.35 },
  { printed: '5', readAs: ['S', 's'], cost: 0.35 },
  { printed: 's', readAs: ['5', '$'], cost: 0.3 },
  { printed: 'u', readAs: ['v', 'n', 'ii'], cost: 0.3 },
  { printed: 'm', readAs: ['n', 'w', 'rn', 'nn'], cost: 0.3 },
  { printed: 'a', readAs: ['o', 'e', 'Δ'], cost: 0.3 },
  { printed: 'l', readAs: ['1', 'I', '|'], cost: 0.3 },
  { printed: 't', readAs: ['f', '+', '1'], cost: 0.3 },
  { printed: 'd', readAs: ['o', 'cl'], cost: 0.4 },
  { printed: 'i', readAs: ['1', 'l', '!'], cost: 0.3 },
  { printed: 'C', readAs: ['G', '(', '0', 'O'], cost: 0.4 },
  { printed: 'G', readAs: ['6', 'C'], cost: 0.4 },
  { printed: 'D', readAs: ['O', '0', 'P'], cost: 0.4 },
  { printed: 'E', readAs: ['F', '£', 'B'], cost: 0.4 },
  { printed: 'F', readAs: ['E', 'P', 'T'], cost: 0.4 },
  { printed: 'B', readAs: ['8', '3', 'R', 'E'], cost: 0.4 },
  { printed: 'A', readAs: ['4', 'Δ', 'R'], cost: 0.4 },
];

const CASE_COST = 0.1;
const MINOR_MAJOR_CASE_COST = 0.6;
const PUNCTUATION_DROP_COST = 0.25;
const EDIT_COST = 1;
const RARE_SUFFIX_PRIOR = 0.15;
const RARE_ROOT_PRIOR = 0.1;
const DEFAULT_LIMIT = 8;
const MAX_GARBLED_LENGTH = 24;

/** garbled char + printed char to cost. */
const SINGLE = new Map<string, number>();
/** Multi-character misreadings: [garbled text, printed char, cost]. */
const MULTI: (readonly [string, string, number])[] = [];
for (const c of CONFUSIONS) {
  for (const r of c.readAs) {
    if (r.length === 1) {
      const key = r + c.printed;
      SINGLE.set(key, Math.min(SINGLE.get(key) ?? Infinity, c.cost));
    } else MULTI.push([r, c.printed, c.cost]);
  }
}

function substitution(g: string, p: string): number {
  if (g === p) return 0;
  let cost = SINGLE.get(g + p) ?? EDIT_COST;
  if (g.toLowerCase() === p.toLowerCase()) cost = Math.min(cost, g.toLowerCase() === 'm' ? MINOR_MAJOR_CASE_COST : CASE_COST);
  return cost;
}

function dropCost(g: string): number {
  return /[A-Za-z0-9#Δø°+\-/]/.test(g) ? EDIT_COST : PUNCTUATION_DROP_COST;
}

/** Weighted edit distance from garbled text to a printed spelling (both folded). Exported for tests. */
export function misreadDistance(garbled: string, printed: string): number {
  const n = garbled.length;
  const m = printed.length;
  const d: number[][] = [];
  for (let i = 0; i <= n; i++) d.push(new Array<number>(m + 1).fill(Infinity));
  d[0]![0] = 0;
  for (let i = 0; i <= n; i++) {
    const row = d[i]!;
    for (let j = 0; j <= m; j++) {
      if (i === 0 && j === 0) continue;
      let best = Infinity;
      if (i > 0) best = Math.min(best, d[i - 1]![j]! + dropCost(garbled[i - 1]!));
      if (j > 0) best = Math.min(best, row[j - 1]! + EDIT_COST);
      if (i > 0 && j > 0) {
        best = Math.min(best, d[i - 1]![j - 1]! + substitution(garbled[i - 1]!, printed[j - 1]!));
        const p = printed[j - 1]!;
        for (const [read, as, cost] of MULTI) {
          if (as === p && i >= read.length && garbled.startsWith(read, i - read.length)) best = Math.min(best, d[i - read.length]![j - 1]! + cost);
        }
      }
      row[j] = best;
    }
  }
  return d[n]![m]!;
}

interface VocabEntry {
  chord: ParsedChord;
  spelling: string;
  prior: number;
}

let vocabulary: VocabEntry[] | null = null;

function buildVocabulary(): VocabEntry[] {
  const out: VocabEntry[] = [];
  const seen = new Set<string>();
  const add = (chord: ParsedChord, spelling: string, prior: number): void => {
    const folded = normaliseChordText(spelling);
    const key = `${chord.symbol}\n${folded}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ chord, spelling: folded, prior });
  };
  for (const entry of SUGGEST_SUFFIXES) {
    for (const root of SUGGEST_ROOTS) {
      const chord = parseChordSymbol(root + entry.suffix);
      if (chord.kind === 'error') continue;
      const prior = (entry.common ? 0 : RARE_SUFFIX_PRIOR) + (RARE_ROOTS.includes(root) ? RARE_ROOT_PRIOR : 0);
      add(chord, formatChordSymbol(chord, 'plain'), prior);
      add(chord, formatChordSymbol(chord, 'jazz'), prior);
      for (const alias of entry.aliases ?? []) add(chord, root + alias, prior);
    }
  }
  const nc: ParsedChord = { kind: 'no-chord', symbol: 'N.C.' };
  add(nc, 'N.C.', 0);
  add(nc, 'NC', 0);
  return out;
}

function rankPlain(folded: string, limit: number): ChordSuggestion[] {
  vocabulary ??= buildVocabulary();
  const bestBySymbol = new Map<string, ChordSuggestion & { order: number }>();
  vocabulary.forEach((entry, order) => {
    if (Math.abs(entry.spelling.length - folded.length) > 5) return;
    const cost = Math.round((misreadDistance(folded, entry.spelling) + entry.prior) * 1000) / 1000;
    const had = bestBySymbol.get(entry.chord.symbol);
    if (!had || cost < had.cost) bestBySymbol.set(entry.chord.symbol, { chord: entry.chord, cost, matched: entry.spelling, order: had?.order ?? order });
  });
  return [...bestBySymbol.values()]
    .sort((a, b) => a.cost - b.cost || a.order - b.order)
    .slice(0, limit)
    .map(({ chord, cost, matched }) => ({ chord, cost, matched }));
}

/**
 * Ranks the chords a garbled string most likely stands for, best first, with their costs (see the file header).
 * Returns at most `limit` entries (default 8); empty or overlong text gives none.
 */
export function rankChordSymbols(garbled: string, limit = DEFAULT_LIMIT): ChordSuggestion[] {
  const folded = normaliseChordText(garbled);
  if (folded.length === 0 || folded.length > MAX_GARBLED_LENGTH || limit <= 0) return [];
  const out: ChordSuggestion[] = [];
  const have = new Set<string>();
  const push = (sug: ChordSuggestion): void => {
    if (have.has(sug.chord.symbol)) return;
    have.add(sug.chord.symbol);
    out.push(sug);
  };
  const strict = parseChordSymbol(folded);
  if (strict.kind !== 'error') push({ chord: strict, cost: 0, matched: folded });

  const candidates: ChordSuggestion[] = [];
  const slash = folded.lastIndexOf('/');
  if (slash > 0 && slash < folded.length - 1) {
    const bassText = folded.slice(slash + 1);
    let bass: { root: string; cost: number } | null = null;
    for (const root of SUGGEST_ROOTS) {
      const cost = misreadDistance(bassText, root) + (RARE_ROOTS.includes(root) ? RARE_ROOT_PRIOR : 0);
      if (!bass || cost < bass.cost) bass = { root, cost };
    }
    if (bass && bass.cost < EDIT_COST) {
      for (const left of rankPlain(folded.slice(0, slash), limit)) {
        if (left.chord.kind !== 'chord') continue;
        const chord = parseChordSymbol(`${left.chord.symbol}/${bass.root}`);
        if (chord.kind !== 'error') candidates.push({ chord, cost: Math.round((left.cost + bass.cost) * 1000) / 1000, matched: `${left.matched}/${bass.root}` });
      }
    }
  }
  candidates.push(...rankPlain(folded, limit));
  candidates
    .map((c, order) => ({ c, order }))
    .sort((a, b) => a.c.cost - b.c.cost || a.order - b.order)
    .forEach(({ c }) => push(c));
  return out.slice(0, limit);
}

/** The chords a garbled string most likely stands for, best first. See `rankChordSymbols` for the scoring. */
export function suggestChordSymbols(garbled: string): ParsedChord[] {
  return rankChordSymbols(garbled).map((r) => r.chord);
}
