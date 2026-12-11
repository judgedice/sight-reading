import { describe, expect, it } from 'vitest';
import { sampleChart } from '../../../store/test-data.ts';
import { appendTyped, applyReading, buildPlan, cells, defaultTitle, emptyChart, inferStyle, moveChord, parseSymbol, parseTyped, pinShape, placeOnPage, removeChord, rowName, setSymbol, unpinShape } from './model.ts';
import type { ReadResult } from './reader.ts';

const NOW = '2026-03-02T00:00:00.000Z';
let n = 0;
const newId = (): string => `id${++n}`;
const PROGRESSION = 'Em7b5 A7 Cm7 F7 Fm7 Bb7 Ebmaj7';

function typedChart(text = PROGRESSION) {
  return appendTyped(emptyChart({ id: 'c', title: 'T', now: NOW }), parseTyped(text).chords, newId);
}

describe('parseSymbol', () => {
  it('accepts typed and lead-sheet marks, and names the problem in words', () => {
    expect(parseSymbol('Em7b5')).toMatchObject({ ok: true, plain: 'Em7b5' });
    expect(parseSymbol('Eø')).toMatchObject({ ok: true, plain: 'Em7b5' });
    expect(parseSymbol('C-7')).toMatchObject({ ok: true, plain: 'Cm7' });
    expect(parseSymbol('E♭Δ')).toMatchObject({ ok: true, plain: 'Ebmaj7' });
    expect(parseSymbol('Xm7')).toEqual({ ok: false, message: 'A chord symbol starts with a note name from A to G.' });
    expect(parseSymbol('  ')).toEqual({ ok: false, message: '' });
  });
});

describe('parseTyped', () => {
  it('reads the example progression with bars and lines', () => {
    const r = parseTyped('Eø A7 | C-7 F7 | F-7 B♭7 | E♭Δ');
    expect(r.problems).toEqual([]);
    expect(r.chords.map((c) => [c.plain, c.line, c.bar])).toEqual([['Em7b5', 0, 0], ['A7', 0, 0], ['Cm7', 0, 1], ['F7', 0, 1], ['Fm7', 0, 2], ['Bb7', 0, 2], ['Ebmaj7', 0, 3]]);
  });
  it('gives no bars to plain text, starts a line at a new line and reports bad tokens', () => {
    const r = parseTyped('Em7b5 A7\nCm7 Q9');
    expect(r.chords.map((c) => [c.plain, c.line, c.bar])).toEqual([['Em7b5', 0, null], ['A7', 0, null], ['Cm7', 1, null]]);
    expect(r.problems.map((p) => p.token)).toEqual(['Q9']);
  });
  it('does not count an empty bar at the edges', () => {
    expect(parseTyped('| Cm7 | F7 |').chords.map((c) => c.bar)).toEqual([0, 1]);
  });
});

describe('plan, pins and rows', () => {
  it('plans seven chords and names them for the page', () => {
    const { plan, rows } = buildPlan(typedChart());
    expect(plan.steps).toHaveLength(7);
    expect(rows.map((r) => r.display)).toEqual(['Eø', 'A7', 'C-7', 'F7', 'F-7', 'B♭7', 'E♭Δ']);
    expect(rows.every((r) => r.step?.voicing)).toBe(true);
    const t = (k: string, v: Record<string, string | number>): string => `${k}:${v['n']}:${v['name'] ?? ''}:${v['bar'] ?? ''}`;
    expect(rowName(rows[5]!, t)).toBe('boxNoBar:6:B flat 7:');
  });

  it('gives a chord that comes back later the shape it had before', () => {
    const { rows } = buildPlan(typedChart('Eø A7 | C-7 F7 | F-7 B♭7 | D♭7sus D7alt | E♭Δ A♭sus | B♭Δ | Eø A7 | D-7 | B♭-7 E♭7 | FΔ | Eø A7 | Aø D7alt | G7alt | C-7 | A♭7 | B♭° B♭Δ | Eø A7alt | Dø G7alt | C-7 F7 | B♭Δ'));
    const f7 = rows.filter((r) => r.display === 'F7').map((r) => r.step!.voicing!.id);
    expect(f7).toEqual(['x-6-7-5-6-x', 'x-6-7-5-6-x']);
    const shapes = new Set(rows.map((r) => `${r.display} ${r.step!.voicing!.id}`));
    expect(shapes.size).toBe(new Set(rows.map((r) => r.display)).size);
    expect(rows.every((r) => !r.pinned)).toBe(true);
  });

  it('names a chord with its bar when the bar is known', () => {
    const doc = typedChart('Cm7 | F7 | Bb7 | Ebmaj7');
    const { rows } = buildPlan(doc);
    const t = (k: string, v: Record<string, string | number>): string => `${k}:${v['n']}:${v['name']}:${v['bar']}`;
    expect(rowName(rows[3]!, t)).toBe('box:4:E flat major 7:4');
  });

  it('pins one chord, re-plans around it, and unpin restores the first plan', () => {
    const doc = typedChart();
    const first = buildPlan(doc);
    const id = doc.chords[2]!.id;
    const alt = first.rows[2]!.step!.alternatives[0]!;
    const pinned = pinShape(doc, id, alt.id, NOW);
    const after = buildPlan(pinned);
    expect(after.rows[2]!.step!.voicing!.id).toBe(alt.id);
    expect(after.rows[2]!.pinned).toBe(true);
    expect(after.rows.filter((r) => r.pinned)).toHaveLength(1);
    const back = buildPlan(unpinShape(pinned, id, NOW));
    expect(back.rows.map((r) => r.step!.voicing!.id)).toEqual(first.rows.map((r) => r.step!.voicing!.id));
    expect(back.rows[2]!.pinned).toBe(false);
  });

  it('drops a pin when the symbol changes, and with the chord', () => {
    const base = typedChart();
    const id = base.chords[0]!.id;
    const pinned = pinShape(base, id, 'x-1-1-1-1-x', NOW);
    expect(setSymbol(pinned, id, 'Cm7', NOW).pins).toEqual({});
    expect(removeChord(pinned, id, NOW).pins).toEqual({});
    expect(setSymbol(pinned, id, pinned.chords[0]!.symbol, NOW).pins[id]).toBe('x-1-1-1-1-x');
  });

  it('an empty symbol is left out of the plan and does not break the chain', () => {
    const doc = typedChart('Cm7 F7 Bb7');
    const own = { ...doc, chords: doc.chords.map((c, i) => (i === 1 ? { ...c, symbol: '' } : c)) };
    const { rows } = buildPlan(own);
    expect(rows[1]!.step).toBeNull();
    expect(rows[1]!.unsure).toBe(true);
    expect(rows[2]!.step?.voicing).toBeTruthy();
  });
});

describe('reorder', () => {
  it('moves a chord one place; the places on the sheet stay, the chord takes the other one', () => {
    const doc = typedChart('Cm7 F7 | Bb7 | Ebmaj7');
    const ids = doc.chords.map((c) => c.id);
    const moved = moveChord(doc, ids[1]!, 1, NOW);
    expect(moved.chords.map((c) => c.symbol)).toEqual(['Cm7', 'Bb7', 'F7', 'Ebmaj7']);
    expect(moved.chords.map((c) => c.barIndex)).toEqual([0, 0, 1, 2]);
    expect(moveChord(doc, ids[0]!, -1, NOW)).toBe(doc);
    expect(moveChord(doc, ids[3]!, 1, NOW)).toBe(doc);
  });
});

describe('reading and the page', () => {
  const reading: ReadResult = {
    systems: [{ index: 0, band: { x: 0, y: 100, w: 1000, h: 80 }, barlines: [400, 700], firstBar: 5 }],
    chords: [
      { id: 'b', systemIndex: 0, barIndex: 1, box: { x: 450, y: 110, w: 60, h: 40 }, raw: 'Cm7', suggestions: [], chosen: 'C-7', confidence: 0.9 },
      { id: 'a', systemIndex: 0, barIndex: 0, box: { x: 50, y: 110, w: 60, h: 40 }, raw: 'E?', suggestions: [{ display: 'Eø', score: 0.5 }], chosen: null, confidence: 0.3 },
    ],
  };
  it('puts the chords in reading order, keeps what it could not read empty and flags it', () => {
    const doc = applyReading({ ...emptyChart({ id: 'c', title: 'T', now: NOW }), page: { width: 1000, height: 1400, hasImage: true } }, reading);
    expect(doc.chords.map((c) => c.id)).toEqual(['a', 'b']);
    expect(doc.chords[0]!.symbol).toBe('');
    expect(doc.chords[1]!.symbol).toBe('Cm7');
    expect(doc.reading).toBe('done');
    expect(doc.style).toBe('jazz');
    const { rows } = buildPlan(doc);
    expect(rows.map((r) => r.unsure)).toEqual([true, false]);
    expect(rows[1]!.barNumber).toBe(6);
  });
  it('says empty when nothing was found', () => {
    expect(applyReading(emptyChart({ id: 'c', title: 'T', now: NOW }), { systems: [], chords: [] }).reading).toBe('empty');
  });
  it('keeps the tempo marking the reader found, and none when it found none', () => {
    const empty = emptyChart({ id: 'c', title: 'T', now: NOW });
    expect(applyReading(empty, { systems: [], chords: [], tempo: 96.4 }).tempo).toBe(96);
    expect('tempo' in applyReading(empty, { systems: [], chords: [], tempo: null })).toBe(false);
    expect('tempo' in applyReading(empty, { systems: [], chords: [] })).toBe(false);
  });
  it('infers the sheet style', () => {
    expect(inferStyle({ systems: [], chords: [{ ...reading.chords[0]!, chosen: 'Cmaj7' }] })).toBe('plain');
    expect(inferStyle({ systems: [], chords: [{ ...reading.chords[0]!, chosen: 'CΔ' }] })).toBe('jazz');
  });
  it('places a tapped box on the nearest line and the bar under it, in reading order', () => {
    const doc = applyReading(emptyChart({ id: 'c', title: 'T', now: NOW }), reading);
    const p = placeOnPage(doc, 800, 130);
    expect(p).toMatchObject({ systemIndex: 0, barIndex: 2, at: 2 });
    expect(p.box.x).toBeCloseTo(770);
    expect(placeOnPage(doc, 10, 130)).toMatchObject({ barIndex: 0, at: 0 });
  });
});

describe('chart grid cells and titles', () => {
  it('groups chords by bar, and gives a chord of unknown bar its own cell', () => {
    const bars = cells(buildPlan(typedChart('Eø A7 | C-7 F7 | F-7')).rows);
    expect(bars.map((c) => [c.barNumber, c.rows.length])).toEqual([[1, 2], [2, 2], [3, 1]]);
    expect(cells(buildPlan(typedChart('Cm7 F7')).rows).map((c) => c.rows.length)).toEqual([1, 1]);
  });
  it('titles a chart from its file name', () => {
    expect(defaultTitle('Autumn page 1.pdf', 'x')).toBe('Autumn page 1');
    expect(defaultTitle(null, 'Untitled')).toBe('Untitled');
    expect(defaultTitle('.jpg', 'Untitled')).toBe('Untitled');
  });
  it('a stored chart from the store tests plans too', () => {
    expect(buildPlan(sampleChart('s')).rows).toHaveLength(2);
  });
});
