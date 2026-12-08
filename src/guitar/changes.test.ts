import { describe, expect, it } from 'vitest';
import type { ChangesDrill, ChangesRef, Interval, SpelledPitch } from '../core/types.ts';
import { toMidi } from '../theory/index.ts';
import { buildChangesDrill, changesBars, fitFifths, type DrillChord } from './changes.ts';
import { isParseError, parseChordSymbol } from './symbol.ts';
import type { ChordSymbol } from './types.ts';

const chord = (s: string): ChordSymbol => {
  const c = parseChordSymbol(s);
  if (isParseError(c) || c.kind !== 'chord') throw new Error(`not a chord: ${s}`);
  return c;
};
const of = (...pairs: [string, number][]): DrillChord[] => pairs.map(([s, beats]) => ({ chord: chord(s), beats }));

const CONCERT: Interval = { diatonic: 0, chromatic: 0 };
const ALTO: Interval = { diatonic: 5, chromatic: 9 };
// Alto saxophone tier C and flute tier C (written ranges).
const ALTO_RANGE: [number, number] = [58, 84];
const FLUTE_RANGE: [number, number] = [60, 91];

const make = (drill: ChangesDrill, chords: DrillChord[], written: Interval, range: [number, number]): ChangesRef =>
  buildChangesDrill({ chords, drill, written, range, chartId: 'c1', chartTitle: 'Test', fromBar: 1, toBar: 2 });

const name = (p: SpelledPitch): string => `${p.step}${p.alter === 0 ? '' : p.alter > 0 ? '#'.repeat(p.alter) : 'b'.repeat(-p.alter)}`;
const writtenNames = (r: ChangesRef): string[] => r.notes.map((n) => name(n.written));
const concertNames = (r: ChangesRef): string[] => r.notes.map((n) => name(n.concert));

describe('chord tones drill', () => {
  it('plays 1-3-5-7 of each seventh chord, a note a beat, for a flute (concert pitch)', () => {
    const r = make('chord-tones', of(['Cmaj7', 4], ['Dm7', 4]), CONCERT, FLUTE_RANGE);
    expect(writtenNames(r)).toEqual(['C', 'E', 'G', 'B', 'D', 'F', 'A', 'C']);
    expect(concertNames(r)).toEqual(writtenNames(r));
    expect(r.notes.map((n) => n.beat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(r.notes.every((n) => n.beats === 1)).toBe(true);
    expect(r.bars).toBe(2);
  });

  it('writes an alto saxophone drill a major sixth up while the concert notes stay as the chart has them', () => {
    // Concert Dm7 G7 Cmaj7 is written Bm7 E7 Amaj7 for alto sax.
    const r = make('chord-tones', of(['Dm7', 4], ['G7', 4], ['Cmaj7', 4]), ALTO, ALTO_RANGE);
    expect(writtenNames(r)).toEqual(['B', 'D', 'F#', 'A', 'E', 'G#', 'B', 'D', 'A', 'C#', 'E', 'G#']);
    expect(concertNames(r)).toEqual(['D', 'F', 'A', 'C', 'G', 'B', 'D', 'F', 'C', 'E', 'G', 'B']);
    // Written minus sounding is nine semitones, in every note.
    for (const n of r.notes) expect(toMidi(n.written) - toMidi(n.concert)).toBe(9);
  });

  it('keeps every note inside the instrument range and starts each chord at the root nearest the line', () => {
    const chords = of(['Dm7', 4], ['G7', 4], ['Cmaj7', 4], ['Cmaj7', 4]);
    for (const [written, range] of [[ALTO, ALTO_RANGE], [CONCERT, FLUTE_RANGE]] as const) {
      const r = make('chord-tones', chords, written, range);
      for (const n of r.notes) {
        const m = toMidi(n.written);
        expect(m).toBeGreaterThanOrEqual(range[0]);
        expect(m).toBeLessThanOrEqual(range[1]);
      }
      // An ascending arpeggio ends high, so the next root is at most a major seventh from the last note (the nearest root that fits).
      for (let i = 4; i < r.notes.length; i += 4) {
        expect(Math.abs(toMidi(r.notes[i]!.written) - toMidi(r.notes[i - 1]!.written))).toBeLessThanOrEqual(11);
      }
    }
  });

  it('ascends within a chord and fits the chord length: one tone for a beat, three for three beats, bouncing after four', () => {
    const r = make('chord-tones', of(['Cmaj7', 1], ['Dm7', 2], ['G7', 3], ['Cmaj7', 6]), CONCERT, FLUTE_RANGE);
    expect(writtenNames(r)).toEqual(['C', 'D', 'F', 'G', 'B', 'D', 'C', 'E', 'G', 'B', 'G', 'E']);
    expect(r.notes.map((n) => n.beat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(r.bars).toBe(3);
  });

  it('plays 1-3-5 for a triad and bounces back down when the chord is longer', () => {
    const r = make('chord-tones', of(['C', 4]), CONCERT, FLUTE_RANGE);
    expect(writtenNames(r)).toEqual(['C', 'E', 'G', 'E']);
  });

  it('spells flats and sharps the way the Chord tones view does', () => {
    const r = make('chord-tones', of(['Bbmaj7', 4], ['Ebm7', 4]), CONCERT, FLUTE_RANGE);
    expect(writtenNames(r)).toEqual(['Bb', 'D', 'F', 'A', 'Eb', 'Gb', 'Bb', 'Db']);
    // Each written pitch has the octave its MIDI number says.
    expect(r.notes.map((n) => toMidi(n.written) % 12)).toEqual([10, 2, 5, 9, 3, 6, 10, 1]);
  });
});

describe('roots drill', () => {
  it('holds each root for its chord and keeps the line low and close', () => {
    const r = make('roots', of(['Dm7', 4], ['G7', 4], ['Cmaj7', 8]), CONCERT, FLUTE_RANGE);
    expect(writtenNames(r)).toEqual(['D', 'G', 'C']);
    expect(r.notes.map((n) => [n.beat, n.beats])).toEqual([[0, 4], [4, 4], [8, 8]]);
    expect(r.bars).toBe(4);
    const midis = r.notes.map((n) => toMidi(n.written));
    for (let i = 1; i < midis.length; i++) expect(Math.abs(midis[i]! - midis[i - 1]!)).toBeLessThanOrEqual(6);
  });

  it('writes the alto roots a sixth up and keeps them in range', () => {
    const r = make('roots', of(['Dm7', 4], ['G7', 4], ['Cmaj7', 4]), ALTO, ALTO_RANGE);
    expect(writtenNames(r)).toEqual(['B', 'E', 'A']);
    expect(concertNames(r)).toEqual(['D', 'G', 'C']);
    for (const n of r.notes) expect(toMidi(n.written)).toBeGreaterThanOrEqual(58);
  });
});

describe('guide tones drill', () => {
  it('plays the third then the seventh, half the chord each, joined by step', () => {
    const r = make('guide-tones', of(['Dm7', 4], ['G7', 4], ['Cmaj7', 4]), CONCERT, FLUTE_RANGE);
    expect(writtenNames(r)).toEqual(['F', 'C', 'B', 'F', 'E', 'B']);
    expect(r.notes.map((n) => [n.beat, n.beats])).toEqual([[0, 2], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2]]);
    // C (the 7th of Dm7) to B (the 3rd of G7) and F to E are a semitone apart: the voice leading is smooth.
    const midis = r.notes.map((n) => toMidi(n.written));
    expect(Math.abs(midis[1]! - midis[2]!)).toBe(1);
    expect(Math.abs(midis[3]! - midis[4]!)).toBe(1);
  });

  it('gives a chord of one beat its third only, and a triad its third for the whole chord', () => {
    const r = make('guide-tones', of(['Cmaj7', 1], ['F', 4]), CONCERT, FLUTE_RANGE);
    expect(writtenNames(r)).toEqual(['E', 'A']);
    expect(r.notes.map((n) => [n.beat, n.beats])).toEqual([[0, 1], [1, 4]]);
  });

  it('writes alto guide tones in the sax key and picks the key signature to suit', () => {
    const r = make('guide-tones', of(['Dm7', 4], ['G7', 4], ['Cmaj7', 4]), ALTO, ALTO_RANGE);
    expect(writtenNames(r)).toEqual(['D', 'A', 'G#', 'D', 'C#', 'G#']);
    expect(r.concertFifths).toBe(0);
    expect(r.writtenFifths).toBe(3);
  });
});

describe('the drill reference', () => {
  it('rejects nothing to play and a range under an octave', () => {
    expect(() => make('roots', [], CONCERT, FLUTE_RANGE)).toThrow(RangeError);
    expect(() => make('roots', of(['C', 4]), CONCERT, [60, 66])).toThrow(RangeError);
  });

  it('counts bars from beats', () => {
    expect(changesBars(1)).toBe(1);
    expect(changesBars(4)).toBe(1);
    expect(changesBars(5)).toBe(2);
    expect(changesBars(32)).toBe(8);
  });

  it('fits the key signature to the notes', () => {
    const p = (step: SpelledPitch['step'], alter: SpelledPitch['alter']): SpelledPitch => ({ step, alter, octave: 4 });
    expect(fitFifths([p('C', 0), p('E', 0), p('G', 0)])).toBe(0);
    expect(fitFifths([p('B', -1), p('E', -1), p('F', 0), p('A', 0)])).toBe(-2);
    expect(fitFifths([p('F', 1), p('C', 1), p('G', 0)])).toBe(2);
  });
});
