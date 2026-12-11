/**
 * The tones of a chord as note names, written for an instrument. Pure: no DOM, no platform code.
 *
 * The chord symbol is read by `parseChordSymbol`, its root and bass are moved by the instrument's written-minus-sounding
 * interval (the same `tryTransposePitch` the corpus uses), and each tone is spelled from the written root by `degreeNoteName`.
 * Tones keep the chord's letter names: a single flat or sharp stays as spelled (the seventh of D flat 7 is C flat, the third
 * of C sharp major is E sharp). Only a name that would need a double accidental is written as the plain neighbour (a double
 * flat is a natural). Roots are chosen apart from the tones, and are never E sharp, B sharp, C flat or F flat.
 *
 * Guide tones are the third and the seventh (the sixth of a sixth chord stands in for the seventh). A suspended chord has
 * no third, so its fourth or second is marked in its place.
 *
 * A transposed root is written the way a chart would print it: G sharp, D sharp and A sharp (and the like) give way to
 * A flat, E flat and B flat when the sharp spelling would need respelled or repeated letters.
 */
import type { Interval, Step } from '../core/types.ts';
import { tryTransposePitch } from '../theory/index.ts';
import { formatChordSymbol } from './symbol.ts';
import type { ChordSymbol, Degree, NoteName, SymbolStyle } from './types.ts';
import { degreeNoteName } from './voicings.ts';

const STEP_PC: Readonly<Record<Step, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const AWKWARD = new Set(['E#', 'B#', 'Cb', 'Fb']);

/** The degrees that are guide tones. */
const GUIDE: ReadonlySet<Degree> = new Set<Degree>(['b3', '3', 'b7', '7', 'bb7', '6', '4', '2']);

/** The order tones are listed in: root, third, fifth, seventh, then the extensions upwards. */
const ORDER: readonly Degree[] = ['R', '2', 'b3', '3', '4', 'b5', '5', '#5', '6', 'bb7', 'b7', '7', 'b9', '9', '#9', '11', '#11', 'b13', '13'];

export interface ChordToneNote {
  degree: Degree;
  /** Written note name in plain text: "A", "C#", "Bb". */
  name: string;
  guide: boolean;
}

export interface ChordNotes {
  /** The chord symbol for the player's instrument (the concert symbol when the instrument does not transpose). */
  symbol: string;
  /** The concert symbol, as in the chart. */
  concertSymbol: string;
  /** True when the written and concert symbols read differently. */
  transposed: boolean;
  tones: readonly ChordToneNote[];
  /** The written root as a plain name: "A", "C#", "Bb". */
  root: string;
  /** Written bass note of a slash chord, or null. */
  bass: string | null;
}

/** "Bb" to "B♭", "F#" to "F♯", for display. */
export function prettyNote(name: string): string {
  return name[0]! + name.slice(1).replace('b', '♭').replace('#', '♯');
}

/** A note name at most one accidental away from natural, and not E sharp, B sharp, C flat or F flat. */
function readable(step: Step, alter: number): NoteName {
  const pc = (((STEP_PC[step] + alter) % 12) + 12) % 12;
  const plain = alter === 0 || (Math.abs(alter) === 1 && !AWKWARD.has(step + (alter > 0 ? '#' : 'b')));
  if (plain) return { step, alter: alter as -1 | 0 | 1, pc };
  const name = alter > 0 ? SHARP_NAMES[pc]! : FLAT_NAMES[pc]!;
  return { step: name[0] as Step, alter: name.length === 1 ? 0 : name[1] === '#' ? 1 : -1, pc };
}

function nameOf(n: NoteName): string {
  return n.step + (n.alter === 0 ? '' : n.alter > 0 ? '#' : 'b');
}

/** Moves a note name up by the interval, spelled readably. */
export function transposeNote(n: NoteName, by: Interval): NoteName {
  if (by.chromatic === 0 && by.diatonic === 0) return n;
  const p = tryTransposePitch({ step: n.step, alter: n.alter, octave: 4 }, by);
  if (p) return readable(p.step, p.alter);
  const flat = FLAT_NAMES[(((n.pc + by.chromatic) % 12) + 12) % 12]!;
  return readable(flat[0] as Step, flat.length === 1 ? 0 : -1);
}

/**
 * A tone's name as the chord spells it: a single flat or sharp keeps its letter, so the seventh of D flat 7 is C flat, not B.
 * Only a double accidental is simplified (to the plain neighbour `readable` picks).
 */
/** Splits a spelled name such as "Abb" or "F##" and makes it readable: no double accidental, no E sharp, B sharp, C flat or F flat. Used to judge roots only. */
function readableName(spelled: string): string {
  const step = spelled[0] as Step;
  const rest = spelled.slice(1);
  const alter = rest.length === 0 ? 0 : rest[0] === '#' ? rest.length : -rest.length;
  return nameOf(readable(step, alter));
}

function toneName(spelled: string): string {
  const step = spelled[0] as Step;
  const rest = spelled.slice(1);
  if (rest.length <= 1) return spelled;
  const alter = rest[0] === '#' ? rest.length : -rest.length;
  return nameOf(readable(step, alter));
}

/** The degrees named by a chord symbol, in listing order. */
export function chordDegrees(c: ChordSymbol): readonly Degree[] {
  const set = new Set<Degree>(['R']);
  const has = (a: ChordSymbol['alterations'][number]): boolean => c.alterations.includes(a);
  const ext = c.extension;
  const adds = c.adds;
  const sevenths = ext >= 7;
  const q = c.quality;

  // Third, or the suspended tone that replaces it.
  if (c.sus === 4) set.add('4');
  else if (c.sus === 2) set.add('2');
  else set.add(q === 'minor' || q === 'minor-major' || q === 'half-diminished' || q === 'diminished' ? 'b3' : '3');

  // Fifth.
  if (c.alt) set.add('b5');
  else if (q === 'half-diminished' || q === 'diminished') set.add('b5');
  else if (q === 'augmented') set.add('#5');
  else if (has('b5') || has('#5')) {
    if (has('b5')) set.add('b5');
    if (has('#5')) set.add('#5');
  } else set.add('5');

  // Sixth or seventh.
  if (ext === 6) set.add('6');
  if (q === 'diminished') {
    if (sevenths) set.add('bb7');
  } else if (q === 'minor-major' || (q === 'major' && sevenths)) set.add('7');
  else if (q === 'half-diminished' || c.alt || ((q === 'dominant' || q === 'minor' || q === 'augmented') && sevenths)) set.add('b7');

  // Extensions the symbol names.
  if (c.alt) {
    set.add('b9');
    set.add('#9');
    set.add('b13');
  }
  if (ext >= 9 || adds.includes(9)) set.add('9');
  // The natural 11 clashes with the major third, so a 13 chord leaves it out; a minor 13 keeps it, as m11 does.
  if (ext === 11 || adds.includes(11) || (ext >= 13 && (q === 'minor' || q === 'minor-major'))) set.add('11');
  if (ext >= 13 || adds.includes(13)) set.add('13');
  if (has('b9')) {
    set.add('b9');
    set.delete('9');
  }
  if (has('#9')) {
    set.add('#9');
    if (!has('b9') && ext < 9 && !adds.includes(9)) set.delete('9');
  }
  if (has('#11')) {
    set.add('#11');
    set.delete('11');
  }
  if (has('b13')) {
    set.add('b13');
    set.delete('13');
  }
  return ORDER.filter((d) => set.has(d));
}

interface Spelling {
  root: NoteName;
  tones: ChordToneNote[];
  /** Tones that had to be respelled to stay readable. */
  respelled: number;
  /** Letters used by more than one tone. */
  repeats: number;
  accidentals: number;
}

function noteOfName(name: string): NoteName {
  const step = name[0] as Step;
  const alter = name.length === 1 ? 0 : name[1] === '#' ? 1 : -1;
  return { step, alter: alter as -1 | 0 | 1, pc: (((STEP_PC[step] + alter) % 12) + 12) % 12 };
}

/**
 * The chords a root is judged by: the quality's family of everyday chords, as degree lists. One root is chosen for the
 * whole family, so the extensions a symbol happens to name never move it (concert E7, E9, E13 and E7b9 on an alto
 * saxophone all keep one written root). Suspensions, added tones and alterations of the fifth are left out of it.
 */
function familyDegrees(c: ChordSymbol): readonly (readonly Degree[])[] {
  const q = c.quality;
  if (q === 'dominant') {
    const base: Degree[] = ['R', '3', '5', 'b7'];
    return [base, [...base, '9'], [...base, '9', '13'], [...base, 'b9'], [...base, '#9'], [...base, '#11'], [...base, 'b13']];
  }
  if (q === 'major') {
    const base: Degree[] = ['R', '3', '5', '7'];
    return [base, ['R', '3', '5', '6'], [...base, '9'], [...base, '9', '#11'], [...base, '9', '13']];
  }
  if (q === 'minor') {
    const base: Degree[] = ['R', 'b3', '5', 'b7'];
    return [base, ['R', 'b3', '5', '6'], [...base, '9'], [...base, '9', '11'], [...base, '9', '11', '13']];
  }
  if (q === 'minor-major') return [['R', 'b3', '5', '7'], ['R', 'b3', '5', '7', '9']];
  if (q === 'half-diminished') return [['R', 'b3', 'b5', 'b7'], ['R', 'b3', 'b5', 'b7', '11']];
  if (q === 'diminished') return [['R', 'b3', 'b5', 'bb7']];
  return [['R', '3', '#5', 'b7']];
}

function spell(chord: ChordSymbol, root: NoteName, degrees: readonly Degree[] = chordDegrees(chord), judging = false): Spelling {
  let respelled = 0;
  const tones = degrees.map((degree): ChordToneNote => {
    if (degree === 'R') return { degree, name: nameOf(root), guide: false };
    const raw = degreeNoteName(root, degree);
    const name = judging ? readableName(raw) : toneName(raw);
    if (name !== raw) respelled++;
    return { degree, name, guide: GUIDE.has(degree) };
  });
  // An E sharp, B sharp, C flat or F flat is better than two tones on one letter.
  for (const tone of tones) {
    if (tone.degree === 'R' || repeatsIn(tones) === 0) continue;
    const raw = degreeNoteName(root, tone.degree);
    if (raw === tone.name || raw.length > 2) continue;
    const before = repeatsIn(tones);
    const was = tone.name;
    tone.name = raw;
    if (repeatsIn(tones) < before) respelled--;
    else tone.name = was;
  }
  return { root, tones, respelled, repeats: repeatsIn(tones), accidentals: tones.filter((t) => t.name.length > 1).length };
}

function repeatsIn(tones: readonly ChordToneNote[]): number {
  const letters = tones.map((t) => t.name[0]!);
  return letters.length - new Set(letters).size;
}

/** The ways to write a pitch class as a root: the flat name and the sharp name, or the natural. Never E sharp or the like. */
function enharmonicRoots(pc: number): NoteName[] {
  const out: NoteName[] = [];
  for (const name of [FLAT_NAMES[pc]!, SHARP_NAMES[pc]!]) {
    const root = noteOfName(name);
    if (!out.some((r) => r.step === root.step && r.alter === root.alter)) out.push(root);
  }
  return out;
}

/**
 * The root spelling a chart would print: of the written root and its enharmonic names, the one whose chord family (see
 * `familyDegrees`) has fewest repeated letters, then fewest respelled tones, then fewest accidentals, then flats, summed
 * over the family, judged with the plain-neighbour names so that the choice of root does not depend on how the tones are
 * finally written. The chord's own tones are then spelled from that root, so the root never depends on its extensions.
 */
function bestSpelling(chord: ChordSymbol, written: NoteName): Spelling {
  const family = familyDegrees(chord);
  const roots = [written, ...enharmonicRoots(written.pc)];
  const rank = (root: NoteName): number[] => {
    const spelled = family.map((degrees) => spell(chord, root, degrees, true));
    const sum = (f: (x: Spelling) => number): number => spelled.reduce((n, x) => n + f(x), 0);
    return [sum((x) => x.repeats), sum((x) => x.respelled), sum((x) => x.accidentals), root.alter > 0 ? 1 : 0];
  };
  let best = roots[0]!;
  let bestRank = rank(best);
  for (const r of roots.slice(1)) {
    const a = rank(r);
    const i = a.findIndex((v, k) => v !== bestRank[k]);
    if (i >= 0 && a[i]! < bestRank[i]!) {
      best = r;
      bestRank = a;
    }
  }
  return spell(chord, best);
}

/** An inserted chord's place in its progression: the chord it leads to and how far above that chord's root it stands. */
export interface SpellLead {
  target: ChordSymbol;
  by: Interval;
}

/**
 * The chord's tones as note names for an instrument whose written pitch is `written` above sounding pitch.
 *
 * The written root is chosen in one of two ways, never from the chord's extensions. A chord of the chart takes the root a
 * chart would print for its family (`bestSpelling`). A chord a reharmonization put in (`lead`) is spelled from the chord it
 * leads to: the V7 of F sharp minor is C sharp 7, a tritone substitute is the flat second above its target.
 */
export function chordNotes(chord: ChordSymbol, written: Interval, style: SymbolStyle, lead?: SpellLead): ChordNotes {
  const moved = transposeNote(chord.root, written);
  const transposing = written.chromatic !== 0 || written.diatonic !== 0;
  const led = lead && transposing ? transposeNote(noteOfName(chordNotes(lead.target, written, style).root), lead.by) : null;
  const spelling = led ? spell(chord, led) : transposing ? bestSpelling(chord, moved) : spell(chord, moved);
  const root = spelling.root;
  let bass = chord.bass ? transposeNote(chord.bass, written) : null;
  if (bass && transposing) {
    // A bass that is also a chord tone takes that tone's spelling, so a chart never shows both F# and Gb.
    const pc = bass.pc;
    const tone = spelling.tones.find((t) => noteOfName(t.name).pc === pc);
    if (tone) bass = noteOfName(tone.name);
  }
  const symbol = formatChordSymbol({ ...chord, root, bass, symbol: '' }, style);
  const concertSymbol = formatChordSymbol(chord, style);
  return { symbol, concertSymbol, transposed: symbol !== concertSymbol, tones: spelling.tones, root: nameOf(root), bass: bass ? nameOf(bass) : null };
}
