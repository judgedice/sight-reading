/**
 * From a chord symbol to the tones a jazz guitarist actually plays.
 *
 * A chord is reduced to four slots in close-position order: root, third, fifth, seventh.
 * - The third slot holds the 3rd, or the suspended 4th or 2nd.
 * - The seventh slot holds the 7th, or the 6th of a sixth chord, or the diminished 7th.
 * - The root slot may be given to a 9th (b9, 9, #9): "9 for root".
 * - The fifth slot may be given to a 13th (13, b13) or a #11/b5: "13 for 5". An 11 takes it on a minor 11 chord.
 *
 * Third and seventh slots are the guide tones and are in every voicing. The fifth is the first tone left out, the root
 * the second. Each substitute is marked:
 *   named    the symbol asks for it (the 9 of C9, the b9 of C7b9, either altered 9th of C7alt)
 *   implied  the symbol allows it without asking (the 9 inside C13)
 *   added    a colour beyond the symbol (a 9 on plain C7); the planner charges for these outside the `full` profile
 *
 * Plain triads are played the way a comping guitarist plays them: a major triad as a 6 chord, a minor triad as a
 * minor 7, a sus triad as a 7sus, a diminished triad as a diminished 7 and an augmented triad as a 7#5. A dominant 11
 * without "sus" is played as a 9sus.
 */
import type { ChordSymbol, Degree } from './types.ts';

export interface DegreeInfo {
  /** Semitones above the root, 0 to 11. */
  semitones: number;
  /** Letter steps above the root, 0 to 6, used to spell the note. */
  diatonic: number;
}

export const DEGREES: Readonly<Record<Degree, DegreeInfo>> = {
  R: { semitones: 0, diatonic: 0 },
  b9: { semitones: 1, diatonic: 1 },
  '9': { semitones: 2, diatonic: 1 },
  '2': { semitones: 2, diatonic: 1 },
  '#9': { semitones: 3, diatonic: 1 },
  b3: { semitones: 3, diatonic: 2 },
  '3': { semitones: 4, diatonic: 2 },
  '4': { semitones: 5, diatonic: 3 },
  '11': { semitones: 5, diatonic: 3 },
  '#11': { semitones: 6, diatonic: 3 },
  b5: { semitones: 6, diatonic: 4 },
  '5': { semitones: 7, diatonic: 4 },
  '#5': { semitones: 8, diatonic: 4 },
  b13: { semitones: 8, diatonic: 5 },
  '6': { semitones: 9, diatonic: 5 },
  '13': { semitones: 9, diatonic: 5 },
  bb7: { semitones: 9, diatonic: 6 },
  b7: { semitones: 10, diatonic: 6 },
  '7': { semitones: 11, diatonic: 6 },
};

export type ToneStatus = 'named' | 'implied' | 'added';

export interface Substitute {
  degree: Degree;
  status: ToneStatus;
}

export interface ChordTones {
  third: Degree;
  /** Null for an altered dominant, which has no plain fifth. */
  fifth: Degree | null;
  /** True when the symbol itself alters the fifth (ø, °, +, b5, #5): the fifth is then a named colour. */
  fifthNamed: boolean;
  seventh: Degree;
  rootSubs: readonly Substitute[];
  fifthSubs: readonly Substitute[];
}

/** The slot tones and substitutes for a chord. Pure function of the symbol. */
export function chordTones(c: ChordSymbol): ChordTones {
  const has = (a: (typeof c.alterations)[number]): boolean => c.alterations.includes(a);
  const ext = c.extension;
  const has9 = ext === 9 || c.adds.includes(9);
  const natural9 = (addedOk: boolean): Substitute[] =>
    has9 ? [{ degree: '9', status: 'named' }] : ext >= 11 ? [{ degree: '9', status: 'implied' }] : addedOk ? [{ degree: '9', status: 'added' }] : [];
  const susThird: Degree | null = c.sus === 4 ? '4' : c.sus === 2 ? '2' : null;
  const alteredFifth: Degree | null = has('#5') ? '#5' : has('b5') ? 'b5' : null;

  switch (c.quality) {
    case 'major': {
      const fifthSubs: Substitute[] = [];
      if (ext === 13 || c.adds.includes(13)) fifthSubs.push({ degree: '13', status: 'named' });
      if (has('#11')) fifthSubs.push({ degree: '#11', status: 'named' });
      const sevenSus = susThird !== null && ext === 5;
      return {
        third: susThird ?? '3',
        fifth: alteredFifth ?? '5',
        fifthNamed: alteredFifth !== null,
        seventh: sevenSus ? 'b7' : ext <= 6 ? '6' : '7',
        rootSubs: c.sus === 2 ? [] : natural9(true),
        fifthSubs,
      };
    }
    case 'minor':
    case 'minor-major': {
      const fifthSubs: Substitute[] = [];
      if (ext === 11 || c.adds.includes(11)) fifthSubs.push({ degree: '11', status: 'named' });
      if (ext === 13 || c.adds.includes(13)) fifthSubs.push({ degree: '13', status: 'named' });
      return {
        third: 'b3',
        fifth: alteredFifth ?? '5',
        fifthNamed: alteredFifth !== null,
        seventh: c.quality === 'minor-major' ? '7' : ext === 6 ? '6' : 'b7',
        rootSubs: natural9(true),
        fifthSubs: ext === 6 ? fifthSubs.filter((s) => s.degree !== '13') : fifthSubs,
      };
    }
    case 'half-diminished':
      return { third: 'b3', fifth: 'b5', fifthNamed: true, seventh: 'b7', rootSubs: natural9(false), fifthSubs: [] };
    case 'diminished':
      return { third: 'b3', fifth: 'b5', fifthNamed: true, seventh: 'bb7', rootSubs: [], fifthSubs: [] };
    case 'augmented':
      return { third: '3', fifth: '#5', fifthNamed: true, seventh: 'b7', rootSubs: [{ degree: '9', status: 'added' }], fifthSubs: [] };
    case 'dominant': {
      if (c.alt) {
        return {
          third: '3',
          fifth: null,
          fifthNamed: false,
          seventh: 'b7',
          rootSubs: [
            { degree: 'b9', status: 'named' },
            { degree: '#9', status: 'named' },
          ],
          fifthSubs: [
            { degree: 'b13', status: 'named' },
            { degree: 'b5', status: 'named' },
          ],
        };
      }
      // A dominant 11 without "sus" is voiced as a 9sus: the 3rd would clash with the 11th.
      const third: Degree = susThird ?? (ext === 11 ? '4' : '3');
      const rootSubs: Substitute[] = [];
      if (has('b9')) rootSubs.push({ degree: 'b9', status: 'named' });
      if (has('#9')) rootSubs.push({ degree: '#9', status: 'named' });
      if (rootSubs.length === 0 && c.sus !== 2) rootSubs.push(...natural9(true));
      const fifthSubs: Substitute[] = [];
      if (ext === 13 || c.adds.includes(13)) fifthSubs.push({ degree: '13', status: 'named' });
      if (has('b13') && alteredFifth !== '#5') fifthSubs.push({ degree: 'b13', status: 'named' });
      if (has('#11') && alteredFifth !== 'b5') fifthSubs.push({ degree: '#11', status: 'named' });
      if (has('#5') && has('b5')) fifthSubs.push({ degree: 'b5', status: 'named' });
      if (fifthSubs.length === 0 && alteredFifth === null) fifthSubs.push({ degree: '13', status: 'added' });
      return { third, fifth: alteredFifth ?? '5', fifthNamed: alteredFifth !== null, seventh: 'b7', rootSubs, fifthSubs };
    }
  }
}

/** One choice of tones for a voicing, before it is laid on strings. */
export interface ToneSet {
  /** Tones from the lowest voice to the highest. */
  degrees: readonly Degree[];
  rootless: boolean;
  /** Tones marked `added`. */
  added: readonly Degree[];
  /** Named colour groups (the 9th group, the 5th/13th group) with no member in the set. */
  omitted: number;
}

function semis(d: Degree): number {
  return DEGREES[d].semitones;
}

/** Wraps an ordered list of degrees as a tone set, or returns null when two of them are the same pitch class. */
export function toneSet(t: ChordTones, degrees: readonly Degree[]): ToneSet | null {
  const pcs = new Set(degrees.map(semis));
  if (pcs.size !== degrees.length) return null;
  const subs = [...t.rootSubs, ...t.fifthSubs];
  const added = degrees.filter((d) => subs.some((s) => s.degree === d && s.status === 'added'));
  const group9 = t.rootSubs.filter((s) => s.status === 'named').map((s) => s.degree);
  const group5 = t.fifthSubs.filter((s) => s.status === 'named').map((s) => s.degree);
  if (t.fifthNamed && t.fifth !== null) group5.push(t.fifth);
  let omitted = 0;
  for (const g of [group9, group5]) if (g.length > 0 && !g.some((d) => degrees.includes(d))) omitted++;
  return { degrees, rootless: !degrees.includes('R'), added, omitted };
}

/** The four-slot fillings in close-position slot order (root, third, fifth, seventh). */
export function fourNoteFillings(t: ChordTones): readonly (readonly [Degree, Degree, Degree, Degree])[] {
  const roots: Degree[] = ['R', ...t.rootSubs.map((s) => s.degree)];
  const fifths: Degree[] = [...(t.fifth === null ? [] : [t.fifth]), ...t.fifthSubs.map((s) => s.degree)];
  const out: [Degree, Degree, Degree, Degree][] = [];
  for (const r of roots) for (const f of fifths) out.push([r, t.third, f, t.seventh]);
  return out;
}

/** Every colour a three-note guide-tone shape or an extended shell may add to the 3rd and 7th: the 5th first. */
export function colourTones(t: ChordTones): readonly Degree[] {
  return [...(t.fifth === null ? [] : [t.fifth]), ...t.rootSubs.map((s) => s.degree), ...t.fifthSubs.map((s) => s.degree)];
}
