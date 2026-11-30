// Fuzzy matcher: real OCR misreadings are recovered, exact text comes first, and the ranking is deterministic.
import { describe, expect, it } from 'vitest';
import { misreadDistance, rankChordSymbols, suggestChordSymbols } from './suggest.ts';

const symbols = (garbled: string): string[] => suggestChordSymbols(garbled).map((c) => c.symbol);

describe('suggestChordSymbols', () => {
  // Real OCR outputs for B♭Δ, B♭-7, A♭sus, E♭Δ, B♭° and D7alt.
  it.each([
    ['BSA', 'Bbmaj7'],
    ['Bb—7', 'Bbm7'],
    ['Abs us', 'Absus'],
    ['EbA', 'Ebmaj7'],
    ['BBC)', 'Bbdim'],
    ['D 7 alt.', 'D7alt'],
  ])('recovers %j as %s (top suggestion)', (garbled, want) => {
    expect(symbols(garbled)[0]).toBe(want);
  });

  it.each([
    ['FA', 'Fmaj7'],
    ['E0', 'Em7b5'],
    ['C-T', 'Cm7'],
    ['G7a1t', 'G7alt'],
    ['Ebrn7', 'Ebm7'],
    ['DbTsus', 'Db7sus'],
    ['C_7', 'Cm7'],
    ['Ab7.', 'Ab7'],
    ['Eb—7/Bb', 'Ebm7/Bb'],
  ])('recovers %j as %s within the first two', (garbled, want) => {
    expect(symbols(garbled).slice(0, 2)).toContain(want);
  });

  it('puts text the parser accepts first, at cost 0', () => {
    for (const text of ['A7', 'Bbmaj7', 'F#m7b5', 'C/E', 'N.C.', 'G7alt']) {
      const ranked = rankChordSymbols(text);
      expect(ranked[0]!.cost).toBe(0);
      expect(ranked[0]!.chord.symbol).toBe(text);
    }
  });

  it('ranks by ascending cost without duplicates', () => {
    for (const g of ['BSA', 'EbA', 'BBC)', 'xx', 'G7a1t', 'C/E', '????']) {
      const ranked = rankChordSymbols(g);
      expect(ranked.length).toBeGreaterThan(0);
      expect(ranked.length).toBeLessThanOrEqual(8);
      for (let i = 1; i < ranked.length; i++) expect(ranked[i]!.cost).toBeGreaterThanOrEqual(ranked[i - 1]!.cost);
      expect(new Set(ranked.map((r) => r.chord.symbol)).size).toBe(ranked.length);
    }
  });

  it('is deterministic and handles empty and overlong text', () => {
    expect(rankChordSymbols('BSA')).toEqual(rankChordSymbols('BSA'));
    expect(suggestChordSymbols('')).toEqual([]);
    expect(suggestChordSymbols('   ')).toEqual([]);
    expect(suggestChordSymbols('x'.repeat(200))).toEqual([]);
    expect(rankChordSymbols('BSA', 3)).toHaveLength(3);
  });
});

describe('misreadDistance', () => {
  it('scores as documented', () => {
    expect(misreadDistance('BbΔ', 'BbΔ')).toBe(0);
    expect(misreadDistance('BSA', 'BbΔ')).toBeCloseTo(0.3 + 0.25, 6); // S for ♭, A for Δ
    expect(misreadDistance('BC)', 'B°')).toBeCloseTo(0.3, 6); // the pair "C)" for °
    expect(misreadDistance('c7', 'C7')).toBeCloseTo(0.1, 6); // case
    expect(misreadDistance('CM7', 'Cm7')).toBeCloseTo(0.6, 6); // M and m are different chords
    expect(misreadDistance('C7.', 'C7')).toBeCloseTo(0.25, 6); // stray punctuation
    expect(misreadDistance('C7', 'C')).toBe(1); // a real character dropped
    expect(misreadDistance('C', 'C7')).toBe(1); // a character supplied
    expect(misreadDistance('CX', 'C7')).toBe(1); // an unrelated substitution
  });
});
