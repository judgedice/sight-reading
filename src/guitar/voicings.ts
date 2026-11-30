/**
 * Voicing generator: every playable comping shape for a chord, derived from theory (no shape tables).
 *
 * Families, each an ordered list of tones laid on a fixed set of strings, low to high:
 *   shell           root, 3rd, 7th. R-3-7 on strings 6-5-4 and 5-4-3; R-7-3 on strings 6-4-3 and 5-3-2.
 *   guide-tone      rootless: 3rd and 7th (either below) plus one colour on top, on strings 5-4-3, 4-3-2 and 3-2-1.
 *   drop-2          the four inversions of the four-slot chord with the second voice from the top dropped an octave,
 *                   on strings 4-3-2-1 and 5-4-3-2.
 *   drop-3          the same with the third voice from the top dropped, on strings 6-4-3-2 and 5-3-2-1.
 *   shell-extended  a shell with one colour on top: R-3-7-x on strings 5-4-3-2 and 6-5-4-3, R-7-3-x on 6-4-3-2 and
 *                   5-3-2-1 (the common 9, 7#9 and 6/9 grips).
 * Slot fillings and substitutions (9 for root, 13 for 5, sus for 3, altered tones) come from tones.ts.
 *
 * Laying out: the lowest voice may sit at any fret of its string with the right pitch class; each next voice is the
 * nearest pitch above the previous one, which fixes its fret. A shape is kept when every fret exists, the fretted
 * notes cover at most `maxSpan` frets and `assignFingers` finds a fingering. The string sets allow at most one
 * unplayed string between played ones (drop-3 and the R-7-3 shells), never more.
 *
 * The same fret pattern reached through two families is listed once, under the first family in the order above.
 * The result is sorted by position, then family, then id, so it is deterministic.
 */
import { tryTransposePitch } from '../theory/index.ts';
import { assignFingers } from './fingering.ts';
import { chordTones, colourTones, DEGREES, fourNoteFillings, toneSet, type ChordTones, type ToneSet } from './tones.ts';
import type { ChordSymbol, Degree, NoteName, ParsedChord, Voicing, VoicingFamily, VoicingNote, VoicingOptions } from './types.ts';

export const STANDARD_TUNING: readonly number[] = [40, 45, 50, 55, 59, 64];
export const DEFAULT_FRET_COUNT = 15;
export const DEFAULT_MAX_SPAN = 4;

export const VOICING_FAMILIES: readonly VoicingFamily[] = ['shell', 'guide-tone', 'drop-2', 'drop-3', 'shell-extended'];

interface Layout {
  family: VoicingFamily;
  strings: readonly number[];
  set: ToneSet;
}

const SHELL_R37: readonly (readonly number[])[] = [
  [0, 1, 2],
  [1, 2, 3],
];
const SHELL_R73: readonly (readonly number[])[] = [
  [0, 2, 3],
  [1, 3, 4],
];
const GUIDE_SETS: readonly (readonly number[])[] = [
  [1, 2, 3],
  [2, 3, 4],
  [3, 4, 5],
];
const DROP2_SETS: readonly (readonly number[])[] = [
  [2, 3, 4, 5],
  [1, 2, 3, 4],
];
const DROP3_SETS: readonly (readonly number[])[] = [
  [0, 2, 3, 4],
  [1, 3, 4, 5],
];
const EXT_R37_SETS: readonly (readonly number[])[] = [
  [1, 2, 3, 4],
  [0, 1, 2, 3],
];

function layouts(t: ChordTones): Layout[] {
  const out: Layout[] = [];
  const push = (family: VoicingFamily, sets: readonly (readonly number[])[], degrees: readonly Degree[]): void => {
    const set = toneSet(t, degrees);
    if (set) for (const strings of sets) out.push({ family, strings, set });
  };
  const { third, seventh } = t;
  push('shell', SHELL_R37, ['R', third, seventh]);
  push('shell', SHELL_R73, ['R', seventh, third]);
  const colours = colourTones(t);
  for (const c of colours) {
    push('guide-tone', GUIDE_SETS, [third, seventh, c]);
    push('guide-tone', GUIDE_SETS, [seventh, third, c]);
  }
  const fillings = fourNoteFillings(t);
  for (const slots of fillings) {
    for (let inv = 0; inv < 4; inv++) {
      // Close position from the bottom: a, b, c, d. Drop 2 lowers c, drop 3 lowers b.
      const [a, b, c, d] = [slots[inv % 4]!, slots[(inv + 1) % 4]!, slots[(inv + 2) % 4]!, slots[(inv + 3) % 4]!];
      push('drop-2', DROP2_SETS, [c, a, b, d]);
      push('drop-3', DROP3_SETS, [b, a, c, d]);
    }
  }
  for (const c of colours) {
    push('shell-extended', EXT_R37_SETS, ['R', third, seventh, c]);
    push('shell-extended', DROP3_SETS, ['R', seventh, third, c]);
  }
  return out;
}

const STEP_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/** Spells a chord degree from the root ("Bb" for the b7 of C); falls back to a flat name past a double accidental. */
export function degreeNoteName(root: NoteName, degree: Degree): string {
  const info = DEGREES[degree];
  const p = tryTransposePitch({ step: root.step, alter: root.alter, octave: 4 }, { diatonic: info.diatonic, chromatic: info.semitones });
  if (!p || !STEP_NAMES.includes(p.step)) return FLAT_NAMES[(root.pc + info.semitones) % 12]!;
  return p.step + (p.alter < 0 ? 'b'.repeat(-p.alter) : '#'.repeat(p.alter));
}

export function voicingId(frets: readonly (number | null)[]): string {
  return frets.map((f) => (f === null ? 'x' : String(f))).join('-');
}

interface Resolved {
  tuning: readonly number[];
  fretCount: number;
  maxSpan: number;
}

export function resolveVoicingOptions(o: VoicingOptions | undefined): Resolved {
  const tuning = o?.tuning ?? STANDARD_TUNING;
  if (tuning.length !== 6 || tuning.some((m) => !Number.isInteger(m))) throw new RangeError('guitar: tuning must be six integer MIDI numbers, lowest string first');
  const fretCount = o?.fretCount ?? DEFAULT_FRET_COUNT;
  const maxSpan = o?.maxSpan ?? DEFAULT_MAX_SPAN;
  if (!Number.isInteger(fretCount) || fretCount < 4 || fretCount > 36) throw new RangeError('guitar: fretCount must be an integer from 4 to 36');
  if (!Number.isInteger(maxSpan) || maxSpan < 2 || maxSpan > 6) throw new RangeError('guitar: maxSpan must be an integer from 2 to 6');
  return { tuning, fretCount, maxSpan };
}

function build(chord: ChordSymbol, layout: Layout, frets: (number | null)[], lo: number, hi: number, r: Resolved, names: Map<Degree, string>): Voicing | null {
  const span = hi === 0 ? 0 : hi - lo + 1;
  const fingering = assignFingers(frets);
  if (!fingering) return null;

  const notes: VoicingNote[] = layout.strings.map((s, i) => {
    const fret = frets[s]!;
    const degree = layout.set.degrees[i]!;
    const midi = r.tuning[s]! + fret;
    let name = names.get(degree);
    if (name === undefined) {
      name = degreeNoteName(chord.root, degree);
      names.set(degree, name);
    }
    return { string: s, fret, midi, pc: midi % 12, degree, name };
  });
  const first = layout.strings[0]!;
  const last = layout.strings[layout.strings.length - 1]!;
  let innerMutes = 0;
  let awkward = fingering.mutedUnderBarre > 0;
  for (let s = first + 1; s < last; s++) {
    if (frets[s] !== null) continue;
    innerMutes++;
    // The finger on the next lower string damps an unplayed string by leaning on it; an open string cannot.
    let below = s - 1;
    while (below > first && frets[below] === null) below--;
    if (frets[below] === 0) awkward = true;
  }
  return {
    id: voicingId(frets),
    frets,
    notes,
    fingers: fingering.fingers,
    barres: fingering.barres,
    position: hi === 0 ? 0 : lo,
    span,
    family: layout.family,
    rootless: layout.set.rootless,
    addedTones: layout.set.added,
    omittedColours: layout.set.omitted,
    innerMutes,
    awkward,
    effort: fingering.effort,
  };
}

function generate(chord: ChordSymbol, r: Resolved): Voicing[] {
  const byId = new Map<string, Voicing>();
  const names = new Map<Degree, string>();
  for (const layout of layouts(chordTones(chord))) {
    const pcs = layout.set.degrees.map((d) => (chord.root.pc + DEGREES[d].semitones) % 12);
    const s0 = layout.strings[0]!;
    const t0 = r.tuning[s0]!;
    // The lowest voice sits at the first fret with its pitch class and again every octave above.
    for (let f0 = (((pcs[0]! - t0) % 12) + 12) % 12; f0 <= r.fretCount; f0 += 12) {
      let pitch = t0 + f0;
      let lo = f0 === 0 ? Infinity : f0;
      let hi = f0;
      const frets: (number | null)[] = [null, null, null, null, null, null];
      frets[s0] = f0;
      let ok = true;
      for (let i = 1; i < pcs.length; i++) {
        const s = layout.strings[i]!;
        // Nearest pitch above the previous voice with the wanted pitch class.
        pitch += ((pcs[i]! - (pitch % 12) + 11) % 12) + 1;
        const fret = pitch - r.tuning[s]!;
        if (fret < 0 || fret > r.fretCount) {
          ok = false;
          break;
        }
        frets[s] = fret;
        if (fret > hi) hi = fret;
        if (fret > 0 && fret < lo) lo = fret;
      }
      if (!ok || (hi > 0 && hi - lo + 1 > r.maxSpan)) continue;
      const id = voicingId(frets);
      if (byId.has(id)) continue;
      const v = build(chord, layout, frets, lo, hi, r, names);
      if (v) byId.set(id, v);
    }
  }
  const familyRank = (v: Voicing): number => VOICING_FAMILIES.indexOf(v.family);
  return [...byId.values()].sort((a, b) => a.position - b.position || familyRank(a) - familyRank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const CACHE_LIMIT = 2048;
const cache = new Map<string, readonly Voicing[]>();

/**
 * Every playable voicing for a chord, sorted by position. "N.C." has none. The result is shared and must not be
 * mutated. Throws RangeError only for invalid options (a tuning that is not six strings, say).
 */
export function generateVoicings(chord: ParsedChord, options?: VoicingOptions): readonly Voicing[] {
  const r = resolveVoicingOptions(options);
  if (chord.kind === 'no-chord') return [];
  // The slash bass does not change the shapes (the planner prefers shapes with that bass), so it is not in the key.
  const { bass: _bass, symbol: _symbol, ...core } = chord;
  const key = JSON.stringify([core, r.tuning, r.fretCount, r.maxSpan]);
  const hit = cache.get(key);
  if (hit) return hit;
  const made = generate(chord, r);
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, made);
  return made;
}
