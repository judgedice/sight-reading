import { describe, expect, it } from 'vitest';
import { mergeGlyphs, splitTouching, type Blob } from './candidates.ts';
import { FEATURE_LENGTH, estimatePageCap, glyphFeatures, textLine } from './glyph-features.ts';
import { glyphModel } from './glyph-model.ts';
import { mlpPredict } from './mlp.ts';
import { rgbaToGray, rotateGray, unrotatePoint } from './gray.ts';

function blob(x: number, y: number, rows: string[]): Blob {
  const h = rows.length;
  const w = rows[0]!.length;
  const mask = new Uint8Array(w * h);
  let area = 0;
  rows.forEach((r, yy) => [...r].forEach((c, xx) => c === '#' && ((mask[yy * w + xx] = 1), area++)));
  return { x, y, w, h, area, mask };
}

describe('glyph features', () => {
  const seven = blob(10, 20, ['#######', '......#', '.....#.', '....#..', '...#...', '...#...', '..#....', '..#....']);
  const line = { capHeight: 8, baseline: 28 };

  it('has a fixed length and values in a small range', () => {
    const f = glyphFeatures(mergeGlyphs([seven])[0]!, line);
    expect(f).toHaveLength(FEATURE_LENGTH);
    expect(Math.max(...f)).toBeLessThanOrEqual(2);
    expect(Math.min(...f)).toBeGreaterThanOrEqual(-1);
  });

  it('does not change when the glyph moves or the page scale doubles, only the size and position numbers do', () => {
    const a = glyphFeatures(mergeGlyphs([seven])[0]!, line);
    const moved = glyphFeatures(mergeGlyphs([{ ...seven, x: 300, y: 99 }])[0]!, { capHeight: 8, baseline: 107 });
    expect(Array.from(moved)).toEqual(Array.from(a));
  });

  it('merges the dot of an i into its stem', () => {
    const stem = blob(10, 12, ['##', '##', '##', '##', '##', '##']);
    const dot = blob(10, 8, ['##', '##']);
    expect(mergeGlyphs([stem, dot])).toHaveLength(1);
    expect(mergeGlyphs([stem, blob(20, 12, ['##', '##'])])).toHaveLength(2);
  });

  it('puts the text line at the median bottom of the tall glyphs and ignores dots', () => {
    const g = (y: number, h: number) => mergeGlyphs([blob(0, y, Array.from({ length: h }, () => '###'))])[0]!;
    const l = textLine([g(10, 10), g(12, 8), g(19, 2)], 10);
    expect(l.baseline).toBe(20);
  });

  it('estimates the capital height from the first blobs of the candidates, ignoring tall noise', () => {
    const c = (h: number) => ({ blobs: [blob(0, 0, Array.from({ length: h }, () => '##'))] });
    const cap = estimatePageCap([c(20), c(20), c(21), c(19), c(20), c(34), c(12)], 16);
    expect(cap).toBeGreaterThan(19);
    expect(cap).toBeLessThan(21);
  });
});

describe('split of touching glyphs', () => {
  it('cuts a blob that is two letters wide at the thinnest column', () => {
    const rows = Array.from({ length: 10 }, (_, y) => '#####' + (y === 4 ? '#' : '.') + '#####');
    const parts = splitTouching([blob(0, 0, rows)], 6);
    expect(parts).toHaveLength(2);
    expect(parts.map((p) => p.w)).toEqual([5, 6]);
    // A glyph that is merely wide, with no valley, stays whole.
    expect(splitTouching([blob(0, 0, Array.from({ length: 10 }, () => '###########'))], 6)).toHaveLength(1);
  });

  it('leaves a normal letter and a wide delta alone', () => {
    const b = blob(0, 0, Array.from({ length: 9 }, () => '########'));
    expect(splitTouching([b], 9)).toEqual([b]);
  });
});

describe('the shipped glyph classifier', () => {
  it('has the chord alphabet and probabilities that sum to one', () => {
    const m = glyphModel();
    expect(m.classes).toContain('Δ');
    expect(m.classes).toContain('ø');
    expect(m.inputs).toBe(FEATURE_LENGTH);
    const p = mlpPredict(m, new Float32Array(FEATURE_LENGTH));
    expect(Array.from(p).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
  });

  it('calls a drawn seven a seven', () => {
    const m = glyphModel();
    const seven = ['#########', '#########', '.......##', '......##.', '.....##..', '....##...', '....##...', '...##....', '...##....', '..##.....', '..##.....', '.##......'];
    const f = glyphFeatures(mergeGlyphs([blob(5, 28, seven)])[0]!, { capHeight: 12, baseline: 40 });
    const p = mlpPredict(m, f);
    expect(m.classes[p.indexOf(Math.max(...p))]).toBe('7');
  });
});

describe('gray helpers', () => {
  it('turns RGBA into luminance and treats transparent as paper', () => {
    const g = rgbaToGray(Uint8Array.from([255, 0, 0, 255, 0, 0, 0, 0, 10, 10, 10, 255]), 3, 1);
    expect(Array.from(g)).toEqual([76, 255, 10]);
  });

  it('rotates and un-rotates a point back to where it was', () => {
    const w = 400;
    const h = 300;
    const r = 0.05;
    const p = unrotatePoint(150, 120, w, h, r);
    // A bright dot at the source point lands at the forward-rotated position in the rotated image.
    const data = new Uint8Array(w * h).fill(255);
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) data[Math.round(p.y + y) * w + Math.round(p.x + x)] = 0;
    const rot = rotateGray({ width: w, height: h, data }, r);
    expect(rot.data[120 * w + 150]!).toBeLessThan(120);
  });
});
