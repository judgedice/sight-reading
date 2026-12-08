// Chord tones as note names, written for an instrument.
import { describe, expect, it } from 'vitest';
import { chordNotes, prettyNote } from './chord-notes.ts';
import { parseChordSymbol } from './symbol.ts';
import type { ChordSymbol } from './types.ts';

const CONCERT = { diatonic: 0, chromatic: 0 };
const ALTO = { diatonic: 5, chromatic: 9 };
const TENOR_BB = { diatonic: 8, chromatic: 14 };
const TRUMPET_BB = { diatonic: 1, chromatic: 2 };
const HORN_F = { diatonic: 4, chromatic: 7 };

function chord(text: string): ChordSymbol {
  const c = parseChordSymbol(text);
  if (c.kind !== 'chord') throw new Error(`"${text}" is not a chord`);
  return c;
}
const names = (text: string, iv = CONCERT) => chordNotes(chord(text), iv, 'plain').tones.map((t) => t.name);
const guides = (text: string, iv = CONCERT) =>
  chordNotes(chord(text), iv, 'plain')
    .tones.filter((t) => t.guide)
    .map((t) => t.name);

describe('chord tones by quality (concert)', () => {
  it.each([
    ['C', ['C', 'E', 'G']],
    ['Cmaj7', ['C', 'E', 'G', 'B']],
    ['Cm', ['C', 'Eb', 'G']],
    ['Cm7', ['C', 'Eb', 'G', 'Bb']],
    ['Cmmaj7', ['C', 'Eb', 'G', 'B']],
    ['C7', ['C', 'E', 'G', 'Bb']],
    ['Cm7b5', ['C', 'Eb', 'Gb', 'Bb']],
    ['Cdim', ['C', 'Eb', 'Gb']],
    ['Cdim7', ['C', 'Eb', 'Gb', 'A']],
    ['Caug', ['C', 'E', 'G#']],
    ['C7#5', ['C', 'E', 'G#', 'Bb']],
    ['Csus', ['C', 'F', 'G']],
    ['C7sus4', ['C', 'F', 'G', 'Bb']],
    ['Csus2', ['C', 'D', 'G']],
    ['C6', ['C', 'E', 'G', 'A']],
    ['Cm6', ['C', 'Eb', 'G', 'A']],
    ['C6/9', ['C', 'E', 'G', 'A', 'D']],
    ['Cadd9', ['C', 'E', 'G', 'D']],
  ])('%s', (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it.each([
    ['C9', ['C', 'E', 'G', 'Bb', 'D']],
    ['Cmaj9', ['C', 'E', 'G', 'B', 'D']],
    ['Cm9', ['C', 'Eb', 'G', 'Bb', 'D']],
    ['C11', ['C', 'E', 'G', 'Bb', 'D', 'F']],
    ['Cm11', ['C', 'Eb', 'G', 'Bb', 'D', 'F']],
    ['C13', ['C', 'E', 'G', 'Bb', 'D', 'F', 'A']],
  ])('extended: %s', (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it.each([
    ['C7b9', ['C', 'E', 'G', 'Bb', 'Db']],
    ['C7#9', ['C', 'E', 'G', 'Bb', 'D#']],
    ['C7#11', ['C', 'E', 'G', 'Bb', 'F#']],
    ['C7b13', ['C', 'E', 'G', 'Bb', 'Ab']],
    ['C7b5', ['C', 'E', 'Gb', 'Bb']],
    ['C7alt', ['C', 'E', 'Gb', 'Bb', 'Db', 'D#', 'Ab']],
    ['Cmaj7#11', ['C', 'E', 'G', 'B', 'F#']],
  ])('altered: %s', (text, expected) => {
    expect(names(text)).toEqual(expected);
  });
});

describe('guide tones', () => {
  it('are the third and seventh', () => {
    expect(guides('C7')).toEqual(['E', 'Bb']);
    expect(guides('Cm7')).toEqual(['Eb', 'Bb']);
    expect(guides('Cmaj7')).toEqual(['E', 'B']);
    expect(guides('Cdim7')).toEqual(['Eb', 'A']);
    expect(guides('Cm7b5')).toEqual(['Eb', 'Bb']);
  });
  it('are the third only on a plain triad, and the sixth stands in for the seventh', () => {
    expect(guides('C')).toEqual(['E']);
    expect(guides('C6')).toEqual(['E', 'A']);
  });
  it('are only the seventh on a suspended chord', () => {
    expect(guides('C7sus4')).toEqual(['Bb']);
    expect(guides('Csus')).toEqual([]);
  });
});

describe('written for an instrument', () => {
  it('shows A7 for C7 on alto saxophone, with the concert symbol kept', () => {
    const n = chordNotes(chord('C7'), ALTO, 'plain');
    expect(n.symbol).toBe('A7');
    expect(n.concertSymbol).toBe('C7');
    expect(n.transposed).toBe(true);
    expect(n.tones.map((t) => t.name)).toEqual(['A', 'C#', 'E', 'G']);
    expect(n.tones.filter((t) => t.guide).map((t) => t.name)).toEqual(['C#', 'G']);
  });
  it('does not mark a concert instrument as transposed', () => {
    const n = chordNotes(chord('C7'), CONCERT, 'plain');
    expect(n.transposed).toBe(false);
    expect(n.symbol).toBe('C7');
  });
  it('spells for B flat instruments and the horn in F', () => {
    expect(names('Cmaj7', TRUMPET_BB)).toEqual(['D', 'F#', 'A', 'C#']);
    expect(names('Bb7', TRUMPET_BB)).toEqual(['C', 'E', 'G', 'Bb']);
    expect(chordNotes(chord('Bb7'), TENOR_BB, 'plain').symbol).toBe('C7');
    expect(names('C7', HORN_F)).toEqual(['G', 'B', 'D', 'F']);
  });
  it('uses flats in flat keys', () => {
    expect(names('Eb7', ALTO)).toEqual(['C', 'E', 'G', 'Bb']);
    expect(names('F7', ALTO)).toEqual(['D', 'F#', 'A', 'C']);
    expect(names('Ab7', ALTO)).toEqual(['F', 'A', 'C', 'Eb']);
  });
  it('never writes B sharp, E sharp, C flat, F flat or a double accidental', () => {
    const symbols = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'C#', 'D#', 'G#', 'A#'];
    const suffixes = ['', 'maj7', 'm7', '7', 'm7b5', 'dim7', 'aug', '7alt', '13', '7b9', '7#9', '7#11', 'm11', '6/9', 'maj7#11'];
    for (const iv of [CONCERT, ALTO, TRUMPET_BB, TENOR_BB, HORN_F]) {
      for (const r of symbols) {
        for (const s of suffixes) {
          for (const name of names(r + s, iv)) {
            expect(name, `${r}${s}`).toMatch(/^[A-G][#b]?$/);
            expect(['E#', 'B#', 'Cb', 'Fb']).not.toContain(name);
          }
        }
      }
    }
  });
  it('writes a diminished seventh with a natural sixth, not a double flat seventh', () => {
    expect(names('Bbdim7')).toEqual(['Bb', 'Db', 'E', 'G']);
  });
  it('writes the E sharp root of G sharp minor as F, and spells the rest from F', () => {
    expect(names('G#m7', ALTO)).toEqual(['F', 'Ab', 'C', 'Eb']);
  });
});

describe('slash chords', () => {
  it('give the written bass note', () => {
    const n = chordNotes(chord('C/E'), ALTO, 'plain');
    expect(n.symbol).toBe('A/C#');
    expect(n.bass).toBe('C#');
    expect(n.tones.map((t) => t.name)).toEqual(['A', 'C#', 'E']);
  });
  it('have no bass note otherwise', () => {
    expect(chordNotes(chord('C7'), CONCERT, 'plain').bass).toBeNull();
  });
});

describe('symbol style', () => {
  it('follows the chart style', () => {
    const n = chordNotes(chord('Bbmaj7'), ALTO, 'jazz');
    expect(n.symbol).toBe('GΔ');
    expect(n.concertSymbol).toBe('B♭Δ');
  });
});

describe('prettyNote', () => {
  it('shows flats and sharps as symbols', () => {
    expect(prettyNote('Bb')).toBe('B♭');
    expect(prettyNote('F#')).toBe('F♯');
    expect(prettyNote('B')).toBe('B');
  });
});
