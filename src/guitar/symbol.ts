/**
 * Chord symbol parser and formatter.
 *
 * Grammar (after normalisation: whitespace removed, ♭ ♯ and look-alike glyphs folded, see `normaliseChordText`):
 *
 *   chord   = "N.C." | root suffix* [ "/" root ]
 *   root    = letter A to G (either case) with an optional "b" or "#"
 *   suffix  = one of CHORD_TOKENS, in any order that makes sense; "(" ")" and "," are separators
 *
 * Tokens match without regard to case, except that a lone "M" is major and a lone "m" is minor, and "o" (diminished)
 * and "h" (half-diminished) must be lower case. A leading "-" is minor and a leading "+" is augmented; later in the
 * symbol "-9" and "+9" are a flat and a sharp alteration and a bare "+" is "#5".
 *
 * The result is canonical: every spelling of the same chord gives a deeply equal `ChordSymbol`, and
 * `parseChordSymbol(formatChordSymbol(c, style))` gives `c` back for both styles.
 */
import type { Step } from '../core/types.ts';
import type { Alteration, ChordQuality, ChordSymbol, Extension, NoteName, ParseError, ParsedChord, SymbolStyle } from './types.ts';

const STEP_PC: Readonly<Record<Step, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ALTERATION_ORDER: readonly Alteration[] = ['b5', '#5', 'b9', '#9', '#11', 'b13'];

export type ChordTokenKind = 'major' | 'minor' | 'diminished' | 'half-diminished' | 'augmented' | 'sus' | 'add' | 'alt' | 'number' | 'alteration' | 'separator';

export interface ChordToken {
  /** The text as typed (lower case unless `caseSensitive`). */
  text: string;
  kind: ChordTokenKind;
  /** True when the token must match exactly as written. */
  caseSensitive: boolean;
}

type TokenValue = number | Alteration | 'delta' | 'plus' | null;
interface TokenDef extends ChordToken {
  value: TokenValue;
}

const tok = (text: string, kind: ChordTokenKind, value: TokenValue = null, caseSensitive = false): TokenDef => ({ text, kind, value, caseSensitive });

/** Tried in this order at each position; the parser backtracks, so "madd9" reads as "m" + "add9" although "ma" comes first. */
const TOKEN_DEFS: readonly TokenDef[] = [
  tok('major', 'major'),
  tok('minor', 'minor'),
  tok('maj', 'major'),
  tok('min', 'minor'),
  tok('ma', 'major'),
  tok('mi', 'minor'),
  tok('M', 'major', null, true),
  tok('m', 'minor', null, true),
  tok('Δ', 'major', 'delta', true),
  tok('^', 'major', 'delta', true),
  tok('diminished', 'diminished'),
  tok('dim', 'diminished'),
  tok('°', 'diminished', null, true),
  tok('o', 'diminished', null, true),
  tok('ø', 'half-diminished', null, true),
  tok('h', 'half-diminished', null, true),
  tok('augmented', 'augmented'),
  tok('aug', 'augmented'),
  tok('sus4', 'sus', 4),
  tok('sus2', 'sus', 2),
  tok('sus', 'sus', 4),
  tok('add9', 'add', 9),
  tok('add2', 'add', 9),
  tok('add11', 'add', 11),
  tok('add4', 'add', 11),
  tok('add13', 'add', 13),
  tok('altered', 'alt'),
  tok('alt.', 'alt'),
  tok('alt', 'alt'),
  tok('6/9', 'number', 69),
  tok('69', 'number', 69),
  tok('13', 'number', 13),
  tok('11', 'number', 11),
  tok('6', 'number', 6),
  tok('7', 'number', 7),
  tok('9', 'number', 9),
  tok('b13', 'alteration', 'b13'),
  tok('#11', 'alteration', '#11'),
  tok('b5', 'alteration', 'b5'),
  tok('#5', 'alteration', '#5'),
  tok('b9', 'alteration', 'b9'),
  tok('#9', 'alteration', '#9'),
  tok('b6', 'alteration', 'b13'),
  tok('#4', 'alteration', '#11'),
  tok('+11', 'alteration', '#11'),
  tok('-13', 'alteration', 'b13'),
  tok('+5', 'alteration', '#5'),
  tok('-5', 'alteration', 'b5'),
  tok('+9', 'alteration', '#9'),
  tok('-9', 'alteration', 'b9'),
  tok('-', 'minor', null, true),
  tok('+', 'augmented', 'plus', true),
  tok('(', 'separator', null, true),
  tok(')', 'separator', null, true),
  tok(',', 'separator', null, true),
];

/** The suffix tokens the grammar accepts (roots, the slash bass and "N.C." are described in the file header). */
export const CHORD_TOKENS: readonly ChordToken[] = TOKEN_DEFS.map(({ text, kind, caseSensitive }) => ({ text, kind, caseSensitive }));

const GLYPH_FOLDS: readonly (readonly [RegExp, string])[] = [
  [/\s+/g, ''],
  [/[♭𝄬]/gu, 'b'],
  [/[♯＃]/g, '#'],
  [/[Δ△∆▵]/g, 'Δ'],
  [/[øØ∅⌀]/g, 'ø'],
  [/[°º˚○]/g, '°'],
  [/[‐‑‒–—−]/g, '-'],
  [/[（]/g, '('],
  [/[）]/g, ')'],
];

/** Removes whitespace and folds look-alike glyphs (♭ to b, ♯ to #, any triangle to Δ, any dash to -, and so on). */
export function normaliseChordText(text: string): string {
  let s = text;
  for (const [re, to] of GLYPH_FOLDS) s = s.replace(re, to);
  return s;
}

function noteName(step: Step, alter: -1 | 0 | 1): NoteName {
  return { step, alter, pc: (STEP_PC[step] + alter + 12) % 12 };
}

/** Reads a root at the start of `s`. Returns every reading, the one with an accidental first. */
function readRoots(s: string, allCaps: boolean): { note: NoteName; length: number }[] {
  const letter = s.charAt(0).toUpperCase();
  if (s.length === 0 || !(letter in STEP_PC)) return [];
  const step = letter as Step;
  const out: { note: NoteName; length: number }[] = [];
  const acc = s.charAt(1);
  if (acc === '#') out.push({ note: noteName(step, 1), length: 2 });
  else if (acc === 'b' || (acc === 'B' && allCaps)) out.push({ note: noteName(step, -1), length: 2 });
  out.push({ note: noteName(step, 0), length: 1 });
  return out;
}

type Spec = Omit<ChordSymbol, 'kind' | 'root' | 'bass' | 'symbol'>;

function interpret(tokens: readonly TokenDef[]): Spec | null {
  let minor = false;
  let majMark = false;
  let delta = false;
  let dim = false;
  let hdim = false;
  let aug = false;
  let sus: 2 | 4 | null = null;
  let ext = 0;
  let six = false;
  let alt = false;
  const adds = new Set<9 | 11 | 13>();
  const alts = new Set<Alteration>();
  let i = 0;
  for (const t of tokens) {
    if (t.kind === 'separator') continue;
    const first = i === 0;
    i++;
    switch (t.kind) {
      case 'major':
        if (majMark || dim || hdim) return null;
        majMark = true;
        delta = t.value === 'delta';
        break;
      case 'minor':
        if (!first) return null;
        minor = true;
        break;
      case 'diminished':
        if (!first) return null;
        dim = true;
        break;
      case 'half-diminished':
        if (!first) return null;
        hdim = true;
        break;
      case 'augmented':
        if (first) aug = true;
        else alts.add('#5');
        break;
      case 'sus':
        if (sus !== null) return null;
        sus = t.value === 2 ? 2 : 4;
        break;
      case 'add':
        adds.add(t.value as 9 | 11 | 13);
        break;
      case 'alt':
        if (alt) return null;
        alt = true;
        break;
      case 'number': {
        const n = t.value as number;
        if (n === 6 || n === 69) {
          if (six) return null;
          six = true;
          if (n === 69) adds.add(9);
        } else if (n > ext) ext = n;
        else return null;
        break;
      }
      case 'alteration':
        // "C-9" is C minor 9 and "C+9" is C augmented 9: a signed alteration cannot open the suffix.
        if (first && (t.text.startsWith('-') || t.text.startsWith('+'))) return null;
        alts.add(t.value as Alteration);
        break;
    }
  }

  let quality: ChordQuality;
  if (dim) {
    if (ext > 7 || six || sus !== null || alt || aug) return null;
    quality = 'diminished';
    alts.delete('b5');
  } else if (hdim) {
    if (six || sus !== null || alt || aug) return null;
    quality = 'half-diminished';
    ext = Math.max(ext, 7);
    alts.delete('b5');
  } else if (minor) {
    if (sus !== null || alt || aug) return null;
    if (majMark) {
      quality = 'minor-major';
      ext = Math.max(ext, 7);
    } else if (alts.has('b5') && ext >= 7) {
      quality = 'half-diminished';
      alts.delete('b5');
    } else if (alts.has('b5') && ext === 0 && !six) {
      quality = 'diminished';
      alts.delete('b5');
    } else quality = 'minor';
  } else if (majMark) {
    if (alt) return null;
    quality = 'major';
    if (ext < 7 && delta && !six) ext = 7;
  } else if (ext >= 7 || alt) {
    quality = 'dominant';
    ext = Math.max(ext, 7);
  } else quality = 'major';

  if (six) ext = ext >= 7 ? 13 : 6;
  if (ext === 0) ext = 5;
  if (aug) {
    if (quality === 'major' && ext === 5 && sus === null && adds.size === 0 && alts.size === 0) quality = 'augmented';
    else alts.add('#5');
  }
  if (alt) alts.clear();
  if (ext >= 9 && ext !== 6) adds.delete(9);
  if (ext >= 11) adds.delete(11);
  if (ext >= 13) adds.delete(13);
  return {
    quality,
    extension: ext as Extension,
    sus,
    adds: [...adds].sort((a, b) => a - b),
    alterations: ALTERATION_ORDER.filter((a) => alts.has(a)),
    alt,
  };
}

function matchToken(def: TokenDef, s: string, pos: number): boolean {
  const piece = s.slice(pos, pos + def.text.length);
  return def.caseSensitive ? piece === def.text : piece.toLowerCase() === def.text;
}

/** Tokenises and interprets a suffix with backtracking. Returns the spec, or how far it got. */
function parseSuffix(s: string): Spec | { furthest: number } {
  let furthest = 0;
  const tokens: TokenDef[] = [];
  const rec = (pos: number): Spec | null => {
    if (pos === s.length) return interpret(tokens);
    for (const def of TOKEN_DEFS) {
      if (!matchToken(def, s, pos)) continue;
      tokens.push(def);
      const r = rec(pos + def.text.length);
      tokens.pop();
      if (r) return r;
    }
    if (pos > furthest) furthest = pos;
    return null;
  };
  return rec(0) ?? { furthest };
}

const MAX_SYMBOL_LENGTH = 40;
const NO_CHORD_RE = /^(n\.?c\.?|nochord)$/i;

function error(input: string, position: number, message: string): ParseError {
  return { kind: 'error', input, position, message };
}

/**
 * Parses a chord symbol as written on a lead sheet or typed in plain text. Forgiving of case and spacing.
 * Never throws: text that is not a chord gives a `ParseError`.
 */
export function parseChordSymbol(text: string): ParsedChord | ParseError {
  const s = normaliseChordText(text);
  if (s.length === 0) return error(text, 0, 'Empty chord symbol.');
  if (NO_CHORD_RE.test(s)) return { kind: 'no-chord', symbol: 'N.C.' };
  if (s.length > MAX_SYMBOL_LENGTH) return error(text, MAX_SYMBOL_LENGTH, 'Too long to be a chord symbol.');
  const allCaps = s === s.toUpperCase() && /[A-Z]{2}/.test(s);
  const roots = readRoots(s, allCaps);
  if (roots.length === 0) return error(text, 0, 'A chord symbol starts with a note name from A to G.');

  let furthest = 0;
  for (const root of roots) {
    const rest = s.slice(root.length);
    // A slash bass is the text after the last "/" when that text is exactly a note name ("6/9" is not).
    const bodies: { body: string; bass: NoteName | null }[] = [];
    const slash = rest.lastIndexOf('/');
    if (slash >= 0) {
      const bassText = rest.slice(slash + 1);
      const bass = readRoots(bassText, allCaps).find((b) => b.length === bassText.length);
      if (bass) bodies.push({ body: rest.slice(0, slash), bass: bass.note });
    }
    bodies.push({ body: rest, bass: null });
    for (const { body, bass } of bodies) {
      const r = parseSuffix(body);
      if ('furthest' in r) {
        furthest = Math.max(furthest, root.length + r.furthest);
        continue;
      }
      const chord: ChordSymbol = { kind: 'chord', root: root.note, ...r, bass, symbol: '' };
      chord.symbol = formatChordSymbol(chord, 'plain');
      return chord;
    }
  }
  return error(text, furthest, `Cannot read "${s.slice(furthest)}" as part of a chord symbol.`);
}

export function isParseError(r: ParsedChord | ParseError): r is ParseError {
  return r.kind === 'error';
}

function formatNote(n: NoteName, style: SymbolStyle): string {
  const acc = n.alter === 0 ? '' : style === 'jazz' ? (n.alter < 0 ? '♭' : '♯') : n.alter < 0 ? 'b' : '#';
  return n.step + acc;
}

function formatBody(c: ChordSymbol, style: SymbolStyle): string {
  const jazz = style === 'jazz';
  const e = c.extension;
  const n = e === 5 ? '' : String(e);
  switch (c.quality) {
    case 'major':
      if (e <= 6) return n;
      return jazz ? (e === 7 ? 'Δ' : `Δ${e}`) : `maj${e}`;
    case 'minor':
      return (jazz ? '-' : 'm') + n;
    case 'minor-major':
      return jazz ? (e === 7 ? '-Δ' : `-Δ${e}`) : `mMaj${e}`;
    case 'dominant':
      return n;
    case 'half-diminished':
      return jazz ? (e === 7 ? 'ø' : `ø${e}`) : `m${e}b5`;
    case 'diminished':
      return (jazz ? '°' : 'dim') + (e === 7 ? '7' : '');
    case 'augmented':
      return jazz ? '+' : 'aug';
  }
}

/** Formats a parsed chord in the lead-sheet style (B♭Δ, C-7, Eø, B♭°7) or as plain text (Bbmaj7, Cm7, Em7b5, Bbdim7). */
export function formatChordSymbol(chord: ParsedChord, style: SymbolStyle): string {
  if (chord.kind === 'no-chord') return 'N.C.';
  const jazz = style === 'jazz';
  let s = formatNote(chord.root, style) + formatBody(chord, style);
  if (chord.sus !== null) s += chord.sus === 2 ? 'sus2' : 'sus';
  for (const a of chord.adds) s += chord.extension === 6 && a === 9 ? '/9' : `add${a}`;
  if (chord.alt) s += 'alt';
  if (chord.alterations.length > 0) {
    const alts = chord.alterations.map((a) => (jazz ? a.replace('b', '♭').replace('#', '♯') : a));
    const afterDigit = /[0-9]$/.test(s);
    if (jazz) s += alts.length === 1 && afterDigit ? alts[0]! : `(${alts.join(',')})`;
    else s += afterDigit ? alts.join('') : `(${alts.join(',')})`;
  }
  if (chord.bass) s += `/${formatNote(chord.bass, style)}`;
  return s;
}

function spokenNote(n: NoteName): string {
  return n.step + (n.alter === 0 ? '' : n.alter < 0 ? ' flat' : ' sharp');
}

/** The chord name in words for screen readers: "B flat major 7", "E half-diminished 7", "D 7 altered". */
export function spokenChordName(chord: ParsedChord): string {
  if (chord.kind === 'no-chord') return 'no chord';
  const e = chord.extension;
  const parts: string[] = [spokenNote(chord.root)];
  switch (chord.quality) {
    case 'major':
      parts.push(e === 5 ? (chord.sus === null ? 'major' : '') : e === 6 ? '6' : `major ${e}`);
      break;
    case 'minor':
      parts.push(e === 5 ? 'minor' : `minor ${e}`);
      break;
    case 'minor-major':
      parts.push(`minor major ${e}`);
      break;
    case 'dominant':
      parts.push(String(e));
      break;
    case 'half-diminished':
      parts.push(`half-diminished ${e}`);
      break;
    case 'diminished':
      parts.push(e === 7 ? 'diminished 7' : 'diminished');
      break;
    case 'augmented':
      parts.push('augmented');
      break;
  }
  if (chord.sus !== null) parts.push(`sus ${chord.sus}`);
  for (const a of chord.adds) parts.push(chord.extension === 6 && a === 9 ? '9' : `add ${a}`);
  if (chord.alt) parts.push('altered');
  for (const a of chord.alterations) parts.push(`${a.startsWith('b') ? 'flat' : 'sharp'} ${a.slice(1)}`);
  if (chord.bass) parts.push(`over ${spokenNote(chord.bass)}`);
  return parts.filter((p) => p !== '').join(' ');
}
