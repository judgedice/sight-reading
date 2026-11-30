// Chord symbol parser and formatter: every notation the grammar accepts, the canonical forms, and the errors.
import { describe, expect, it } from 'vitest';
import { CHORD_TOKENS, formatChordSymbol, normaliseChordText, parseChordSymbol, spokenChordName } from './symbol.ts';
import type { Alteration, ChordQuality, ChordSymbol, Extension } from './types.ts';

function chord(text: string): ChordSymbol {
  const c = parseChordSymbol(text);
  if (c.kind !== 'chord') throw new Error(`"${text}" did not parse as a chord: ${JSON.stringify(c)}`);
  return c;
}

/** [input, canonical plain symbol, jazz-style symbol] */
const TABLE: readonly (readonly [string, string, string])[] = [
  // roots and accidentals
  ['C', 'C', 'C'],
  ['Bb', 'Bb', 'B♭'],
  ['B♭', 'Bb', 'B♭'],
  ['F#', 'F#', 'F♯'],
  ['F♯', 'F#', 'F♯'],
  ['bb', 'Bb', 'B♭'],
  ['EB7', 'Eb7', 'E♭7'],
  ['a b 7', 'Ab7', 'A♭7'],
  // major
  ['Cmaj7', 'Cmaj7', 'CΔ'],
  ['CM7', 'Cmaj7', 'CΔ'],
  ['Cma7', 'Cmaj7', 'CΔ'],
  ['CMaj7', 'Cmaj7', 'CΔ'],
  ['CMAJ7', 'Cmaj7', 'CΔ'],
  ['Cmajor7', 'Cmaj7', 'CΔ'],
  ['CΔ', 'Cmaj7', 'CΔ'],
  ['CΔ7', 'Cmaj7', 'CΔ'],
  ['C△', 'Cmaj7', 'CΔ'],
  ['C∆7', 'Cmaj7', 'CΔ'],
  ['C^7', 'Cmaj7', 'CΔ'],
  ['E♭Δ', 'Ebmaj7', 'E♭Δ'],
  ['Cmaj', 'C', 'C'],
  ['CM', 'C', 'C'],
  ['Cmaj9', 'Cmaj9', 'CΔ9'],
  ['CΔ9', 'Cmaj9', 'CΔ9'],
  ['Cmaj13', 'Cmaj13', 'CΔ13'],
  ['Cmaj7#11', 'Cmaj7#11', 'CΔ(♯11)'],
  ['CΔ(♯11)', 'Cmaj7#11', 'CΔ(♯11)'],
  ['Cmaj7#5', 'Cmaj7#5', 'CΔ(♯5)'],
  ['C+maj7', 'Cmaj7#5', 'CΔ(♯5)'],
  // minor
  ['Cm', 'Cm', 'C-'],
  ['Cmin', 'Cm', 'C-'],
  ['Cmi', 'Cm', 'C-'],
  ['C-', 'Cm', 'C-'],
  ['Cminor', 'Cm', 'C-'],
  ['Cm7', 'Cm7', 'C-7'],
  ['C-7', 'Cm7', 'C-7'],
  ['Cmin7', 'Cm7', 'C-7'],
  ['Cmi7', 'Cm7', 'C-7'],
  ['CMIN7', 'Cm7', 'C-7'],
  ['cm7', 'Cm7', 'C-7'],
  ['C–7', 'Cm7', 'C-7'],
  ['Bb—7', 'Bbm7', 'B♭-7'],
  ['C-9', 'Cm9', 'C-9'],
  ['Cm11', 'Cm11', 'C-11'],
  ['Cm13', 'Cm13', 'C-13'],
  ['Cm6', 'Cm6', 'C-6'],
  ['Cm6/9', 'Cm6/9', 'C-6/9'],
  ['CmMaj7', 'CmMaj7', 'C-Δ'],
  ['Cm(maj7)', 'CmMaj7', 'C-Δ'],
  ['C-Δ', 'CmMaj7', 'C-Δ'],
  ['CmM7', 'CmMaj7', 'C-Δ'],
  ['Cmadd9', 'Cmadd9', 'C-add9'],
  // dominant
  ['C7', 'C7', 'C7'],
  ['C9', 'C9', 'C9'],
  ['C11', 'C11', 'C11'],
  ['C13', 'C13', 'C13'],
  // half-diminished
  ['Cø', 'Cm7b5', 'Cø'],
  ['Cø7', 'Cm7b5', 'Cø'],
  ['CØ', 'Cm7b5', 'Cø'],
  ['Cm7b5', 'Cm7b5', 'Cø'],
  ['C-7b5', 'Cm7b5', 'Cø'],
  ['C-7♭5', 'Cm7b5', 'Cø'],
  ['Cmin7(b5)', 'Cm7b5', 'Cø'],
  ['Cm7-5', 'Cm7b5', 'Cø'],
  ['Ch7', 'Cm7b5', 'Cø'],
  ['Cm9b5', 'Cm9b5', 'Cø9'],
  // diminished
  ['C°', 'Cdim', 'C°'],
  ['Co', 'Cdim', 'C°'],
  ['Cdim', 'Cdim', 'C°'],
  ['C°7', 'Cdim7', 'C°7'],
  ['Co7', 'Cdim7', 'C°7'],
  ['Cdim7', 'Cdim7', 'C°7'],
  ['B♭°', 'Bbdim', 'B♭°'],
  // augmented
  ['C+', 'Caug', 'C+'],
  ['Caug', 'Caug', 'C+'],
  ['C+7', 'C7#5', 'C7♯5'],
  ['Caug7', 'C7#5', 'C7♯5'],
  ['C7+', 'C7#5', 'C7♯5'],
  ['C7#5', 'C7#5', 'C7♯5'],
  // suspended
  ['Csus', 'Csus', 'Csus'],
  ['Csus4', 'Csus', 'Csus'],
  ['Csus2', 'Csus2', 'Csus2'],
  ['C7sus', 'C7sus', 'C7sus'],
  ['C7sus4', 'C7sus', 'C7sus'],
  ['C9sus', 'C9sus', 'C9sus'],
  ['C13sus4', 'C13sus', 'C13sus'],
  ['D♭7sus', 'Db7sus', 'D♭7sus'],
  ['Abs us', 'Absus', 'A♭sus'],
  // sixths, add
  ['C6', 'C6', 'C6'],
  ['C6/9', 'C6/9', 'C6/9'],
  ['C69', 'C6/9', 'C6/9'],
  ['Cadd9', 'Cadd9', 'Cadd9'],
  ['Cadd2', 'Cadd9', 'Cadd9'],
  // alterations, any order, with or without parentheses
  ['C7b9', 'C7b9', 'C7♭9'],
  ['C7(b9)', 'C7b9', 'C7♭9'],
  ['C7-9', 'C7b9', 'C7♭9'],
  ['C7#9', 'C7#9', 'C7♯9'],
  ['C7+9', 'C7#9', 'C7♯9'],
  ['C7b5', 'C7b5', 'C7♭5'],
  ['C7#11', 'C7#11', 'C7♯11'],
  ['C7b13', 'C7b13', 'C7♭13'],
  ['C7b9#11', 'C7b9#11', 'C7(♭9,♯11)'],
  ['C7#11b9', 'C7b9#11', 'C7(♭9,♯11)'],
  ['C7(#9,b13)', 'C7#9b13', 'C7(♯9,♭13)'],
  ['C7 b13 #9', 'C7#9b13', 'C7(♯9,♭13)'],
  ['C7(♭9)(♯5)', 'C7#5b9', 'C7(♯5,♭9)'],
  ['C13b9', 'C13b9', 'C13♭9'],
  ['C9#11', 'C9#11', 'C9♯11'],
  // altered dominant
  ['C7alt', 'C7alt', 'C7alt'],
  ['C7alt.', 'C7alt', 'C7alt'],
  ['Calt', 'C7alt', 'C7alt'],
  ['D 7 alt.', 'D7alt', 'D7alt'],
  ['G7ALT', 'G7alt', 'G7alt'],
  // slash bass
  ['C/E', 'C/E', 'C/E'],
  ['Cm7/Bb', 'Cm7/Bb', 'C-7/B♭'],
  ['F#m7b5/A', 'F#m7b5/A', 'F♯ø/A'],
  ['C6/9/G', 'C6/9/G', 'C6/9/G'],
  ['D/F♯', 'D/F#', 'D/F♯'],
  // no chord
  ['N.C.', 'N.C.', 'N.C.'],
  ['NC', 'N.C.', 'N.C.'],
  ['n.c.', 'N.C.', 'N.C.'],
  ['N. C.', 'N.C.', 'N.C.'],
];

describe('parseChordSymbol', () => {
  it.each(TABLE)('%s -> %s (%s)', (input, plain, jazz) => {
    const c = parseChordSymbol(input);
    expect(c.kind).not.toBe('error');
    if (c.kind === 'error') return;
    expect(c.symbol).toBe(plain);
    expect(formatChordSymbol(c, 'plain')).toBe(plain);
    expect(formatChordSymbol(c, 'jazz')).toBe(jazz);
  });

  it('formatted symbols parse back to the same chord in both styles', () => {
    for (const [input] of TABLE) {
      const c = parseChordSymbol(input);
      expect(parseChordSymbol(formatChordSymbol(c as ChordSymbol, 'plain'))).toEqual(c);
      expect(parseChordSymbol(formatChordSymbol(c as ChordSymbol, 'jazz'))).toEqual(c);
    }
  });

  const STRUCTURE: readonly (readonly [string, ChordQuality, Extension, 2 | 4 | null, readonly Alteration[], boolean])[] = [
    ['Cmaj7', 'major', 7, null, [], false],
    ['C', 'major', 5, null, [], false],
    ['C6', 'major', 6, null, [], false],
    ['C-7', 'minor', 7, null, [], false],
    ['CmMaj7', 'minor-major', 7, null, [], false],
    ['C13', 'dominant', 13, null, [], false],
    ['Cø', 'half-diminished', 7, null, [], false],
    ['C°', 'diminished', 5, null, [], false],
    ['C°7', 'diminished', 7, null, [], false],
    ['C+', 'augmented', 5, null, [], false],
    ['C+7', 'dominant', 7, null, ['#5'], false],
    ['C7sus', 'dominant', 7, 4, [], false],
    ['Csus2', 'major', 5, 2, [], false],
    ['C7b13#9b5', 'dominant', 7, null, ['b5', '#9', 'b13'], false],
    ['C7alt', 'dominant', 7, null, [], true],
  ];
  it.each(STRUCTURE)('%s has the canonical structure', (input, quality, extension, sus, alterations, alt) => {
    const c = chord(input);
    expect({ quality: c.quality, extension: c.extension, sus: c.sus, alterations: c.alterations, alt: c.alt }).toEqual({ quality, extension, sus, alterations, alt });
  });

  it('gives the root and bass as pitch classes with their spelling', () => {
    expect(chord('Bb7').root).toEqual({ step: 'B', alter: -1, pc: 10 });
    expect(chord('F#m').root).toEqual({ step: 'F', alter: 1, pc: 6 });
    expect(chord('Cb9').root).toEqual({ step: 'C', alter: -1, pc: 11 });
    expect(chord('C/E').bass).toEqual({ step: 'E', alter: 0, pc: 4 });
    expect(chord('C').bass).toBeNull();
    expect(chord('C6/9').bass).toBeNull();
    expect(chord('C6/9').adds).toEqual([9]);
    expect(chord('Cadd9').adds).toEqual([9]);
    expect(chord('C9').adds).toEqual([]);
  });

  it('reads a leading sign as the quality and a later sign as an alteration', () => {
    expect(chord('C-9').symbol).toBe('Cm9');
    expect(chord('C7-9').symbol).toBe('C7b9');
    expect(chord('C+9').symbol).toBe('C9#5');
    expect(chord('C7+9').symbol).toBe('C7#9');
    expect(chord('Cb5').symbol).toBe('C(b5)');
    expect(chord('Cmb5').symbol).toBe('Cdim');
  });

  it('distinguishes M from m but nothing else by case', () => {
    expect(chord('CM7').quality).toBe('major');
    expect(chord('Cm7').quality).toBe('minor');
    expect(chord('CDIM7').symbol).toBe('Cdim7');
    expect(chord('cSUS4').symbol).toBe('Csus');
  });

  it.each(['', '   ', 'H7', 'C7x', 'Cfoo', '7', 'C#b', 'Cm7sus', 'Cdim9', 'Cmalt', 'C77', 'C/H', 'hello', 'C'.repeat(60)])('rejects %j with an error value', (input) => {
    const r = parseChordSymbol(input);
    expect(r.kind).toBe('error');
    if (r.kind !== 'error') return;
    expect(r.input).toBe(input);
    expect(r.message.length).toBeGreaterThan(0);
    expect(r.position).toBeGreaterThanOrEqual(0);
  });

  it('reports where it stopped', () => {
    const r = parseChordSymbol('Bb7x9');
    expect(r).toMatchObject({ kind: 'error', position: 3 });
  });

  it('parses the symbols of a typical sheet', () => {
    const sheet = 'Eø A7 C-7 F7 F-7 B♭7 D♭7sus D7alt. E♭Δ A♭sus B♭Δ D-7 B♭-7 G7alt. A♭7 B♭° Dø FΔ'.split(' ');
    expect(sheet.map((t) => chord(t).symbol)).toEqual(
      'Em7b5 A7 Cm7 F7 Fm7 Bb7 Db7sus D7alt Ebmaj7 Absus Bbmaj7 Dm7 Bbm7 G7alt Ab7 Bbdim Dm7b5 Fmaj7'.split(' '),
    );
  });
});

describe('CHORD_TOKENS', () => {
  it('lists every suffix token once, and each parses after a root on its own or after a 7', () => {
    const texts = CHORD_TOKENS.map((t) => t.text);
    expect(new Set(texts).size).toBe(texts.length);
    for (const t of CHORD_TOKENS) {
      if (t.kind === 'separator') continue;
      const alone = parseChordSymbol(`C${t.text}`);
      const after7 = parseChordSymbol(`C7${t.text}`);
      expect(alone.kind === 'chord' || after7.kind === 'chord', t.text).toBe(true);
    }
    for (const want of ['maj', 'M', 'Δ', 'ma', 'm', 'min', '-', 'ø', '°', 'o', 'dim', '+', 'aug', 'sus', 'sus4', 'sus2', '6', '6/9', '9', '11', '13', 'add9', 'b5', '#5', 'b9', '#9', '#11', 'b13', 'alt', 'alt.']) {
      expect(texts).toContain(want);
    }
  });
});

describe('normaliseChordText and spokenChordName', () => {
  it('folds glyphs and removes spacing', () => {
    expect(normaliseChordText(' B♭ — 7 ')).toBe('Bb-7');
    expect(normaliseChordText('F♯△')).toBe('F#Δ');
  });

  it.each([
    ['Cm7', 'C minor 7'],
    ['Bbmaj7', 'B flat major 7'],
    ['Em7b5', 'E half-diminished 7'],
    ['D7alt', 'D 7 altered'],
    ['Absus', 'A flat sus 4'],
    ['Bbdim', 'B flat diminished'],
    ['F#7b9', 'F sharp 7 flat 9'],
    ['C6/9', 'C 6 9'],
    ['C/E', 'C major over E'],
    ['N.C.', 'no chord'],
  ])('%s is spoken as "%s"', (text, spoken) => {
    const c = parseChordSymbol(text);
    if (c.kind === 'error') throw new Error(text);
    expect(spokenChordName(c)).toBe(spoken);
  });
});
