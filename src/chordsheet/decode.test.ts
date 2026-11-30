import { describe, expect, it } from 'vitest';
import { basicGrammar } from './basic-grammar.ts';
import { decodeGlyphs } from './decode.ts';
import { GLYPH_CLASSES } from './glyph-classes.ts';
import { guitarGrammar } from './guitar-grammar.ts';

/** One-hot-ish glyph probabilities: `p` on the class, the rest spread over `alts`. */
function glyph(cls: string, p = 0.95, alts: Record<string, number> = {}): Float32Array {
  const v = new Float32Array(GLYPH_CLASSES.length).fill(0.0001);
  v[GLYPH_CLASSES.indexOf(cls)] = p;
  for (const [c, q] of Object.entries(alts)) v[GLYPH_CLASSES.indexOf(c)] = q;
  return v;
}
const seq = (s: string, p = 0.95): Float32Array[] => [...s].map((c) => glyph(c, p));

describe.each([
  ['guitar grammar', guitarGrammar],
  ['basic grammar', basicGrammar],
])('decodeGlyphs with the %s', (_n, grammar) => {
  it('reads confident glyphs as the symbol itself', () => {
    const r = decodeGlyphs(seq('Cb7'), GLYPH_CLASSES, grammar);
    expect(r.raw).toBe('C♭7');
    expect(r.chosen).toBe('C♭7');
    expect(r.confidence).toBeGreaterThan(0.8);
    expect(r.looksLikeChord).toBe(true);
  });

  it('prefers the grammar-valid second choice over a confident-looking invalid first', () => {
    // The last glyph is 55% "i" and 40% "l": "D7ait" is no chord, "D7alt" is.
    const probs = [...seq('D7a'), glyph('i', 0.55, { l: 0.4 }), glyph('t')];
    const r = decodeGlyphs(probs, GLYPH_CLASSES, grammar);
    expect(r.chosen).toBe('D7alt');
    expect(r.confidence).toBeLessThan(0.95);
  });

  it('maps a misread delta through the matcher and keeps the doubt visible', () => {
    // "BbA" is not a chord; the matcher knows the printed delta is often read as an A.
    const r = decodeGlyphs(seq('BbA'), GLYPH_CLASSES, grammar);
    expect(r.suggestions.map((s) => s.display)).toContain('B♭Δ');
  });

  it('does not guess when the glyphs are not a chord at all', () => {
    const reject = glyph('?', 0.9);
    const r = decodeGlyphs([reject, reject], GLYPH_CLASSES, grammar);
    expect(r.looksLikeChord).toBe(false);
  });

  it('flags an unsure reading with low confidence', () => {
    const r = decodeGlyphs([glyph('E', 0.5, { F: 0.4 }), glyph('7', 0.45, { '1': 0.4 })], GLYPH_CLASSES, grammar);
    expect(r.confidence).toBeLessThan(0.6);
    expect(r.suggestions.length).toBeGreaterThan(1);
  });

  it('returns nothing for no glyphs', () => {
    expect(decodeGlyphs([], GLYPH_CLASSES, grammar)).toMatchObject({ chosen: null, looksLikeChord: false, confidence: 0 });
  });
});

describe('guitarGrammar', () => {
  it('parses lead-sheet symbols and rejects fragments', () => {
    for (const ok of ['Eø', 'C-7', 'B♭Δ', 'D♭7sus', 'G7alt', 'B♭°']) expect(guitarGrammar.parse(ok), ok).not.toBeNull();
    for (const bad of ['7', 'sus', 'A7ait', 'E92']) expect(guitarGrammar.parse(bad), bad).toBeNull();
  });

  it('canonicalises so a trailing dot or spelling does not make two items', () => {
    expect(guitarGrammar.canonical?.('D7alt')).toBe('D7alt');
    expect(guitarGrammar.canonical?.('Bb7')).toBe('B♭7');
    expect(guitarGrammar.canonical?.('zzz')).toBeNull();
  });

  it('scores an exact match 1 and a known misreading lower', () => {
    const s = guitarGrammar.suggest('BbA');
    expect(s[0]!.display).toBe('B♭Δ');
    expect(s[0]!.score).toBeLessThan(1);
    expect(guitarGrammar.suggest('C7')[0]).toEqual({ display: 'C7', score: 1 });
  });
});

describe('basicGrammar', () => {
  it('accepts common symbols and refuses garbage', () => {
    for (const ok of ['C', 'F♯m7♭5', 'B♭Δ7', 'Eø', 'A7alt', 'C/E', 'D7(♭9)']) expect(basicGrammar.parse(ok), ok).not.toBeNull();
    for (const bad of ['H7', 'C7x', 'C(7', '']) expect(basicGrammar.parse(bad), bad).toBeNull();
  });
});
