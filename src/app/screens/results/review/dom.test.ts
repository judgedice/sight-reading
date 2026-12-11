// @vitest-environment jsdom
// The held-short mark keeps clear of what stands under the staff: hairpins, slurs, dynamics, lyrics and the verdict lane
// (round 4). jsdom draws no geometry, so the objects carry their boxes in `data-bbox` ("x,y,w,h" in their own units) and
// `getBBox` reads them back; the layout is a plain table.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Clef, ScoreLayout } from '../../../../core/types.ts';
import { drawExtras } from './dom.ts';
import type { ReviewModel } from './model.ts';

const SVG = 'http://www.w3.org/2000/svg';
const SP = 10;
const TOP = 100;
const BOTTOM = TOP + 4 * SP;

type Obj = { cls: string; tag?: string; box: [number, number, number, number]; inNote?: number };

function setup(objects: Obj[], noteY: number, opts: { endBeat?: number } = {}) {
  const host = document.createElement('div');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'sr-system');
  svg.setAttribute('data-system', '0');
  svg.setAttribute('width', '600');
  // The notation's own group scales its content, as the real one does (a transform the marks must account for).
  const stat = document.createElementNS(SVG, 'g');
  stat.setAttribute('class', 'sr-static');
  stat.setAttribute('transform', 'scale(2)');
  svg.appendChild(stat);
  const own = document.createElementNS(SVG, 'g');
  own.setAttribute('class', 'vf-stavenote sr-note');
  own.setAttribute('data-expected-idx', '0');
  stat.appendChild(own);
  for (const o of objects) {
    const e = document.createElementNS(SVG, o.tag ?? 'g');
    e.setAttribute('class', o.cls);
    e.setAttribute('data-bbox', o.box.join(','));
    // Boxes are given in the system's units; the group above doubles them.
    (o.inNote === undefined ? stat : own).appendChild(e);
    if (o.inNote === undefined) e.setAttribute('data-bbox', o.box.map((v) => v / 2).join(','));
  }
  host.appendChild(svg);
  document.body.appendChild(host);
  const layout = {
    systems: [{ index: 0, firstBar: 1, lastBar: 1, heightPx: 200, staffTopY: TOP, lineSpacing: SP }],
    noteBoxes: new Map(),
    beatToPoint: (b: number) => ({ system: 0, x: 100 + b * 100 }),
    staffY: () => noteY,
  } as unknown as ScoreLayout;
  const model = {
    bars: [{ bar: 1, startBeat: 0 }],
    brackets: [],
    tails: [],
    ghosts: [],
    shorts: [{ idx: 0, beat: 0, writtenBeats: opts.endBeat ?? 2, heldBeats: 1, pitch: { step: 'E', octave: 2, alter: 0 } }],
  } as unknown as ReviewModel;
  drawExtras({ host, layout, model, clef: { name: 'bass' } as unknown as Clef });
  const mark = svg.querySelector('.rv-short')!;
  const held = mark.querySelector('.rv-short-held')!;
  const cy = Number(held.getAttribute('y')) + Number(held.getAttribute('height')) / 2;
  const end = mark.querySelector('.rv-short-end')!.getAttribute('d')!;
  const [, ex, ey0, ey1] = /M([\d.]+) ([\d.-]+)V([\d.-]+)/.exec(end)!.map(Number) as [number, number, number, number];
  return { cy, box: { x0: Number(held.getAttribute('x')), x1: ex, y0: Math.min(ey0, ey1), y1: Math.max(ey0, ey1) } };
}

const boxOf = (o: Obj) => ({ x0: o.box[0], y0: o.box[1], x1: o.box[0] + o.box[2], y1: o.box[1] + o.box[3] });
const meets = (a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0;

const realBBox = (SVGElement.prototype as unknown as { getBBox?: unknown }).getBBox;
beforeEach(() => {
  (SVGElement.prototype as unknown as { getBBox: () => unknown }).getBBox = function (this: Element) {
    const [x, y, width, height] = (this.getAttribute('data-bbox') ?? '0,0,0,0').split(',').map(Number) as [number, number, number, number];
    return { x, y, width, height };
  };
});
afterEach(() => {
  (SVGElement.prototype as unknown as { getBBox?: unknown }).getBBox = realBBox;
  document.body.replaceChildren();
});

describe('the held-short mark keeps clear of what stands under the staff (round 4)', () => {
  it('stays just under the note head where nothing is in the way (middle of the staff)', () => {
    const { cy } = setup([], BOTTOM - 20);
    expect(cy).toBeCloseTo(BOTTOM - 20 + 1.15 * SP, 1);
  });

  it('a low note beside a crescendo hairpin: the mark goes above the head, clear of the hairpin and the lane', () => {
    // The hairpin runs under the staff at 2.2 spaces, from the note on to the right (its box in the system's units).
    const hairpin: Obj = { cls: 'sr-hairpin', box: [95, BOTTOM + 1.8 * SP, 260, 0.8 * SP] };
    const headY = BOTTOM; // on the bottom line
    const { cy, box } = setup([hairpin], headY);
    expect(cy).toBeLessThan(headY);
    expect(meets(box, boxOf(hairpin))).toBe(false);
    // And clear of the lane under the staff.
    expect(box.y1).toBeLessThan(BOTTOM + 1.55 * SP);
  });

  it('a hairpin in the way of a note higher up: the mark leaves its row too', () => {
    const headY = BOTTOM - SP; // second line: the usual place is 1.15 spaces under it, 0.15 under the staff
    const hairpin: Obj = { cls: 'sr-hairpin', box: [95, BOTTOM - 0.2 * SP, 260, 1.4 * SP] };
    const { cy, box } = setup([hairpin], headY);
    expect(meets(box, boxOf(hairpin))).toBe(false);
    expect(cy).toBeLessThan(headY + 1.15 * SP);
  });

  it('a slur and a dynamic under the staff are avoided as well', () => {
    for (const cls of ['sr-slur', 'sr-dynamic']) {
      const o: Obj = { cls, box: [95, BOTTOM - 0.5 * SP, 260, 3 * SP] };
      const headY = BOTTOM - 0.5 * SP; // the usual place, 0.65 spaces under the staff, runs into both
      const { cy, box } = setup([o], headY);
      const zone = cls === 'sr-dynamic' ? { ...boxOf(o), y0: BOTTOM + 1.2 * SP, y1: BOTTOM + 3.4 * SP } : boxOf(o);
      expect(meets(box, zone), cls).toBe(false);
      expect(cy, cls).toBeLessThan(headY);
    }
  });

  it('a lyric line under the staff is avoided', () => {
    const lyric: Obj = { cls: 'sr-lyric', tag: 'text', box: [95, BOTTOM + 0.9 * SP, 300, 1.4 * SP] };
    const headY = BOTTOM - 0.5 * SP; // the usual place, 0.65 under the staff, is on the lyric line
    const { cy, box } = setup([lyric], headY);
    expect(meets(box, boxOf(lyric))).toBe(false);
    expect(cy).toBeLessThan(headY);
  });

  it('with no free place beside the note, it goes under everything that stands there', () => {
    const hairpin: Obj = { cls: 'sr-hairpin', box: [95, BOTTOM + 1.8 * SP, 260, 0.8 * SP] };
    // Heads of other notes fill the rows above the note.
    const crowd: Obj[] = [{ cls: 'vf-notehead', box: [150, BOTTOM - 3 * SP, 10, 4.5 * SP] }];
    const { cy, box } = setup([hairpin, ...crowd], BOTTOM);
    expect(cy).toBeGreaterThan(BOTTOM + 5 * SP);
    expect(meets(box, boxOf(hairpin))).toBe(false);
  });
});
