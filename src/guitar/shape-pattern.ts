/**
 * Movable shapes (PLAN R87): the key of a voicing that ignores where on the neck it sits, and the match against a list of
 * known patterns (the candidate clips in `config/chord-videos.json`). Pure: the patterns come in as data.
 *
 * A shape is the string set it uses and its frets above the lowest fretted fret. `x 7 8 7 8 x` and `x 5 6 5 6 x` are the
 * same shape; `x 6 7 5 6 x` and `x 5 7 5 6 x` are not (another inversion). A shape with an open string is not movable, so
 * it has no key. The same fret shape can serve two chord readings (a half-diminished 7 grip is also a rootless dominant 9):
 * the key finds the pattern, and the chord's family only chooses between patterns that share a key.
 */
import type { ChordSymbol, ParsedChord } from './types.ts';

type Frets = readonly (number | null)[];

/** The key of a list of frets already relative to the lowest fretted fret: "x-0-1-0-1-x". */
export function relativeFretKey(relative: Frets): string {
  return relative.map((f) => (f === null ? 'x' : String(f))).join('-');
}

/**
 * The key of a voicing's shape, or null when it has no movable shape: no sounding string, or an open string (an open
 * string does not move with the hand).
 */
export function shapePatternKey(voicing: { readonly frets: Frets }): string | null {
  const sounding = voicing.frets.filter((f): f is number => f !== null);
  if (sounding.length === 0 || sounding.some((f) => f === 0)) return null;
  const lowest = Math.min(...sounding);
  return relativeFretKey(voicing.frets.map((f) => (f === null ? null : f - lowest)));
}

/**
 * The family a chord is taught under, in the words of the pattern file: `maj7`, `m7`, `7`, `7sus`, `7alt`, `m7b5`,
 * `dim7`, `mMaj7`, `6`, `m6`, or the chord quality when it is none of these.
 */
export function chordFamily(chord: ParsedChord): string {
  if (chord.kind === 'no-chord') return 'none';
  const c: ChordSymbol = chord;
  const seventh = c.extension >= 7;
  switch (c.quality) {
    case 'half-diminished':
      return 'm7b5';
    case 'diminished':
      return seventh ? 'dim7' : 'dim';
    case 'dominant':
      if (c.sus !== null) return '7sus';
      if (c.alt || c.alterations.length > 0) return '7alt';
      return '7';
    case 'minor':
      return seventh ? 'm7' : c.extension === 6 ? 'm6' : 'm';
    case 'minor-major':
      return 'mMaj7';
    case 'major':
      return seventh ? 'maj7' : c.extension === 6 ? '6' : 'major';
    case 'augmented':
      return 'aug';
  }
}

/** What the matcher needs of a pattern. */
export interface ShapePatternLike {
  patternId: string;
  quality: string;
  relativeFrets: Frets;
}

/**
 * The pattern a voicing is an instance of, or null. The string set and the relative frets decide; when two patterns share
 * them, the one whose quality is the chord's family wins, and else the first listed.
 */
export function findShapePattern<P extends ShapePatternLike>(patterns: readonly P[], voicing: { readonly frets: Frets }, chord?: ParsedChord | null): P | null {
  const key = shapePatternKey(voicing);
  if (key === null) return null;
  const same = patterns.filter((p) => relativeFretKey(p.relativeFrets) === key);
  if (same.length <= 1) return same[0] ?? null;
  const family = chord ? chordFamily(chord) : null;
  return same.find((p) => p.quality === family) ?? same[0] ?? null;
}

/** Frets as printed ("x 7 8 7 8 x") to the list a voicing carries. Null when the text is not six frets. */
export function parseFretText(text: string): (number | null)[] | null {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 6) return null;
  const out: (number | null)[] = [];
  for (const p of parts) {
    if (p === 'x' || p === 'X') out.push(null);
    else if (/^\d{1,2}$/.test(p)) out.push(Number(p));
    else return null;
  }
  return out;
}
