/**
 * "Play the changes" (roadmap item 4): the notes of a drill made from a chart's chords, for one instrument. Pure: no DOM,
 * no platform code, and nothing about screens or the session.
 *
 * Each chord is spelled by `chordNotes`, so the written names are the ones the Chord tones view shows (E flat transposition
 * for an alto saxophone, the same names an octave up for a guitar) and the concert names are the chart's own. A name is
 * then put in the instrument's range at the octave nearest the note before it, so the line moves by the smallest leap.
 *
 * Three drills:
 *   roots         the root of each chord, held for the chord's length
 *   chord-tones   the arpeggio 1-3-5-7 (1-3-5 of a triad), one note a beat, up and then back down for the chord's length;
 *                 a chord of one or two beats plays the first one or two tones, three beats 1-3-5
 *   guide-tones   the third, then the seventh, each held half the chord (the third alone for a chord with no seventh)
 */
import type { ChangesDrill, ChangesNote, ChangesRef, Interval, SpelledPitch, Step } from '../core/types.ts';
import { chordNotes } from './chord-notes.ts';
import type { ChordNotes, SpellLead } from './chord-notes.ts';
import type { ChordSymbol, Degree } from './types.ts';

const NATURAL_PC: Readonly<Record<Step, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_ORDER: readonly Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const BEATS_PER_BAR = 4;

/** One chord of the drill with its length in beats. */
export interface DrillChord {
  chord: ChordSymbol;
  beats: number;
  /** Set on a chord a reharmonization put in: the chord it leads to, so it is spelled as the Chord tones view spells it. */
  lead?: SpellLead;
}

export interface ChangesInput {
  chords: readonly DrillChord[];
  drill: ChangesDrill;
  /** Written pitch minus sounding pitch: 0 and 0 for a concert instrument. */
  written: Interval;
  /** The lowest and highest written MIDI note of the drill. */
  range: readonly [number, number];
  /** The chart's own bars the drill covers, for the label. */
  chartId: string;
  chartTitle: string;
  fromBar: number;
  toBar: number;
}

/** Bars of a drill of this many beats. */
export const changesBars = (beats: number): number => Math.max(1, Math.ceil(beats / BEATS_PER_BAR));

/** "Bb" or "F#" at an octave, as a spelled pitch. */
function pitchAt(name: string, midi: number): SpelledPitch {
  const step = name[0] as Step;
  const alter = name.length === 1 ? 0 : name[1] === '#' ? 1 : -1;
  const octave = Math.round((midi - NATURAL_PC[step] - alter) / 12) - 1;
  return { step, alter: alter as SpelledPitch['alter'], octave };
}

/** The MIDI numbers a name has between `lo` and `hi`, low to high. */
function midisOf(name: string, lo: number, hi: number): number[] {
  const step = name[0] as Step;
  const alter = name.length === 1 ? 0 : name[1] === '#' ? 1 : -1;
  const pc = (((NATURAL_PC[step] + alter) % 12) + 12) % 12;
  const out: number[] = [];
  for (let m = lo; m <= hi; m++) if (((m % 12) + 12) % 12 === pc) out.push(m);
  return out;
}

const pick = (n: ChordNotes, degrees: readonly Degree[]): number => n.tones.findIndex((t) => degrees.includes(t.degree));

/** The indexes of the root, third (or its suspended tone), fifth and seventh (or sixth) among a chord's tones; -1 for a tone it lacks. */
function members(n: ChordNotes): { root: number; third: number; fifth: number; seventh: number } {
  const seventh = pick(n, ['bb7', 'b7', '7']);
  return { root: 0, third: pick(n, ['b3', '3', '4', '2']), fifth: pick(n, ['b5', '5', '#5']), seventh: seventh >= 0 ? seventh : pick(n, ['6']) };
}

/** The ascending midis of a chord's tones starting at `root`: each tone the next one above the one before. */
function ascend(names: readonly string[], root: number): number[] {
  const out = [root];
  for (const name of names.slice(1)) {
    const prev = out[out.length - 1]!;
    const pc = midisOf(name, prev + 1, prev + 12)[0];
    out.push(pc ?? prev + 1);
  }
  return out;
}

/** The index sequence of `count` notes bouncing up and down over `n` tones: 0 1 2 3 2 1 0 1 ... */
function bounce(n: number, count: number): number[] {
  const out: number[] = [];
  let i = 0;
  let dir = 1;
  for (let k = 0; k < count; k++) {
    out.push(i);
    if (n === 1) continue;
    if (i + dir > n - 1 || i + dir < 0) dir = -dir;
    i += dir;
  }
  return out;
}

/** The note of the candidates nearest `near`; the first when none is given. */
function nearest(cands: readonly number[], near: number): number {
  let best = cands[0]!;
  for (const c of cands) if (Math.abs(c - near) < Math.abs(best - near)) best = c;
  return best;
}

/** The key signature (fifths, -5 to 5) that needs the fewest accidentals for these notes; the plainer key wins a tie. */
export function fitFifths(pitches: readonly SpelledPitch[]): number {
  let best = 0;
  let bestCost = Infinity;
  for (const f of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
    const cost = pitches.filter((p) => p.alter !== signAlter(p.step, f)).length;
    if (cost < bestCost) {
      best = f;
      bestCost = cost;
    }
  }
  return best;
}

/** The alteration a key signature gives a letter: 1, -1 or 0. */
function signAlter(step: Step, fifths: number): number {
  const i = SHARP_ORDER.indexOf(step);
  if (fifths > 0) return i < fifths ? 1 : 0;
  if (fifths < 0) return SHARP_ORDER.length - 1 - i < -fifths ? -1 : 0;
  return 0;
}

/**
 * The drill for a chart's chords. Throws a `RangeError` when there is nothing to play (no chords, or a range with no
 * room for a chord).
 */
export function buildChangesDrill(o: ChangesInput): ChangesRef {
  const [lo, hi] = o.range;
  if (o.chords.length === 0) throw new RangeError('there are no chords to play');
  if (hi - lo < 12) throw new RangeError(`the range ${lo}-${hi} is under an octave`);
  const concertWritten: Interval = { diatonic: 0, chromatic: 0 };
  const notes: { written: string; concert: string; midi: number; beat: number; beats: number }[] = [];
  let beat = 0;
  let prev: number | null = null;
  for (const c of o.chords) {
    const w = chordNotes(c.chord, o.written, 'plain', c.lead);
    const k = chordNotes(c.chord, concertWritten, 'plain', c.lead);
    const m = members(w);
    const at = (idx: number): { written: string; concert: string } => ({ written: w.tones[idx]!.name, concert: k.tones[idx]?.name ?? w.tones[idx]!.name });
    const push = (idx: number, midi: number, from: number, len: number): void => {
      notes.push({ ...at(idx), midi, beat: from, beats: len });
      prev = midi;
    };
    if (o.drill === 'roots') {
      const cands = midisOf(w.tones[0]!.name, lo, hi);
      push(0, nearest(cands, prev ?? lo + 4), beat, c.beats);
    } else if (o.drill === 'guide-tones') {
      const idxs = [m.third, m.seventh].filter((i) => i >= 0);
      const use = idxs.length === 0 ? [0] : idxs;
      const first = use.length === 1 ? c.beats : Math.ceil(c.beats / 2);
      let from = beat;
      use.forEach((idx, n) => {
        const len = n === 0 ? first : c.beats - first;
        if (len > 0) push(idx, nearest(midisOf(w.tones[idx]!.name, lo, hi), prev ?? (lo + hi) / 2), from, len);
        from += len;
      });
    } else {
      const order = [m.root, m.third, m.fifth, m.seventh].filter((i) => i >= 0);
      const names = order.map((i) => w.tones[i]!.name);
      const used = Math.max(1, Math.min(c.beats, order.length));
      const shown = names.slice(0, used);
      // The root at the octave where the arpeggio fits the range and starts nearest the last note.
      const fits = midisOf(names[0]!, lo, hi).filter((r) => ascend(shown, r).at(-1)! <= hi);
      const root = nearest(fits.length > 0 ? fits : [midisOf(names[0]!, lo, hi)[0] ?? lo], prev ?? lo + 3);
      const chain = ascend(shown, root);
      bounce(used, Math.max(1, Math.round(c.beats))).forEach((j, n) => push(order[j]!, chain[j]!, beat + n, 1));
    }
    beat += c.beats;
  }
  const out: ChangesNote[] = notes.map((n) => ({
    written: pitchAt(n.written, n.midi),
    concert: pitchAt(n.concert, n.midi - o.written.chromatic),
    beat: n.beat,
    beats: n.beats,
  }));
  return {
    drill: o.drill,
    chartId: o.chartId,
    chartTitle: o.chartTitle,
    fromBar: o.fromBar,
    toBar: o.toBar,
    writtenFifths: fitFifths(out.map((n) => n.written)),
    concertFifths: fitFifths(out.map((n) => n.concert)),
    bars: changesBars(beat),
    notes: out,
  };
}
