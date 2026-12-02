// A shape as a strum: frequencies, order, timing, muted and open strings.
import { describe, expect, it } from 'vitest';
import { STRUM_RING_SEC, STRUM_SPREAD_SEC, strumNotes } from './strum.ts';
import { STANDARD_TUNING, generateVoicings, parseChordSymbol } from './index.ts';
import type { Voicing } from './types.ts';

/** A voicing with only what a strum reads: the frets and the sounding notes in the standard tuning. */
function shape(frets: readonly (number | null)[]): Voicing {
  const notes = frets.flatMap((fret, string) => (fret === null ? [] : [{ string, fret, midi: STANDARD_TUNING[string]! + fret, pc: 0, degree: 'R' as const, name: 'C' }]));
  return { id: frets.map((f) => (f === null ? 'x' : String(f))).join('-'), frets, notes } as unknown as Voicing;
}

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const C_OPEN = shape([null, 3, 2, 0, 1, 0]);

describe('strumNotes', () => {
  it('gives C3 E3 G3 C4 E4 for x 3 2 0 1 0, open strings included and the muted string skipped', () => {
    const out = strumNotes(C_OPEN);
    expect(out.map((n) => n.string)).toEqual([1, 2, 3, 4, 5]);
    expect(out[0]!.hz).toBeCloseTo(130.8128, 3);
    expect(out[1]!.hz).toBeCloseTo(164.8138, 3);
    expect(out[2]!.hz).toBeCloseTo(195.9977, 3);
    expect(out[3]!.hz).toBeCloseTo(261.6256, 3);
    expect(out[4]!.hz).toBeCloseTo(329.6276, 3);
    expect(out.map((n) => n.hz)).toEqual([48, 52, 55, 60, 64].map(hz));
  });

  it('plays the open sixth string at E2 and A4 as 440 Hz', () => {
    expect(strumNotes(shape([0, null, null, null, null, null]))[0]!.hz).toBeCloseTo(82.4069, 3);
    expect(strumNotes(shape([null, null, null, null, null, 5]))[0]!.hz).toBeCloseTo(440, 9);
  });

  it('starts each string one spread after the last, low string first, and ends every note together', () => {
    const out = strumNotes(C_OPEN);
    expect(out.map((n) => n.startSec)).toEqual([0, 1, 2, 3, 4].map((i) => i * STRUM_SPREAD_SEC));
    expect(STRUM_SPREAD_SEC).toBe(0.028);
    expect(STRUM_RING_SEC).toBe(2.2);
    for (const n of out) expect(n.startSec + n.durSec).toBeCloseTo(2.2, 12);
  });

  it('strums up from the high string, with the spread and ring given', () => {
    const out = strumNotes(C_OPEN, { direction: 'up', spreadSec: 0.05, ringSec: 1 });
    expect(out.map((n) => n.string)).toEqual([5, 4, 3, 2, 1]);
    expect(out.map((n) => n.startSec)).toEqual([0, 0.05, 0.1, 0.15, 0.2].map((x) => expect.closeTo(x, 12)));
    for (const n of out) expect(n.startSec + n.durSec).toBeCloseTo(1, 12);
  });

  it('plays nothing for a shape with no sounding string', () => {
    expect(strumNotes(shape([null, null, null, null, null, null]))).toEqual([]);
  });

  it('agrees with the notes of a generated voicing', () => {
    const chord = parseChordSymbol('Cmaj7');
    if (chord.kind !== 'chord') throw new Error('parse');
    const v = generateVoicings(chord)[0]!;
    expect(strumNotes(v).map((n) => n.hz)).toEqual(v.notes.map((n) => hz(n.midi)));
  });
});
