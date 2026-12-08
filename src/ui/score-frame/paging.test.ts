// @vitest-environment jsdom
// The reading order of a try that pages (owner, 2026-12-08): the frame shows consecutive lines, the first above the
// second; the beat line goes down the page, then the frame turns at the line break to the next lines and the beat line
// starts again at the top. Driven through the real controller over a whole take, with and without a pickup bar.
import { afterEach, describe, expect, it } from 'vitest';
import * as notationModule from '../../notation/index.ts';
import { ScoreFrameController, type FrameLayoutArgs, type SlotBars } from './controller.ts';
import { bindNotation } from './notation-binding.ts';
import { syntheticPiece } from './paging-fixture.ts';

const notation = bindNotation(notationModule);

interface Config {
  name: string;
  args: FrameLayoutArgs;
}

// The try's frame at 1280 x 800 is 452 px tall (two lines fit at the smallest staff); a phone in portrait gets two
// lines; a tall window and a tablet-height frame get more (QA saw four lines of an eight-bar piece).
const CONFIGS: Config[] = [
  { name: '1280x800', args: { viewport: { width: 1280, height: 800 }, insets: { top: 0, bottom: 0 }, widthPx: 1136, heightPx: 452, bpm: 90, purpose: 'take' } },
  { name: 'phone 390x844', args: { viewport: { width: 390, height: 844 }, insets: { top: 0, bottom: 0 }, widthPx: 330, heightPx: 300, bpm: 90, purpose: 'take' } },
  { name: 'tall 1280x1400', args: { viewport: { width: 1280, height: 1400 }, insets: { top: 0, bottom: 0 }, widthPx: 1136, heightPx: 1000, bpm: 90, purpose: 'take' } },
  { name: 'phone tab 390x660', args: { viewport: { width: 390, height: 660 }, insets: { top: 0, bottom: 34 }, widthPx: 390, bpm: 90 } },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
  document.documentElement.removeAttribute('data-score-frozen');
});

function frame(reducedMotion = true) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const labels: { slots: number[]; bars: SlotBars }[] = [];
  const c = new ScoreFrameController(host, notation, {
    appearance: { reducedMotion: () => reducedMotion, highContrast: () => false },
    onSlotsChange: (slots, _n, bars) => labels.push({ slots, bars }),
  });
  return { host, c, labels };
}

interface Moment {
  /** 1-based lines in the top and bottom slot (null: empty) and the slot the beat line is in. */
  top: number;
  bottom: number | null;
  beat: number;
}

/** Plays a whole take on the playhead and returns each distinct (top, bottom, beat-line slot) in order. */
function playTake(config: Config, bars: number, pickup: boolean, reducedMotion = true) {
  const { host, c, labels } = frame(reducedMotion);
  const p = syntheticPiece(bars, { pickup });
  const info = c.layout(p, config.args, notation.tickablesPerBar(p));
  c.freeze({ width: config.args.widthPx, height: config.args.heightPx ?? 600 });
  const end = info.spans.at(-1)!.startBeat + info.spans.at(-1)!.beats;
  const moments: Moment[] = [];
  const states: number[][] = [];
  for (let b = info.spans[0]!.startBeat; b < end; b += 0.125) {
    c.setPlayhead(b);
    const slots = c.slotSystems();
    const line = c.beatLineAt(b);
    expect(line, `beat ${b}`).not.toBeNull();
    const beat = slots.indexOf(line!.system);
    expect(beat, `the beat line's line is on screen at beat ${b}: ${slots}`).toBeGreaterThanOrEqual(0);
    const m = { top: slots[0]! + 1, bottom: slots[1] === undefined ? null : slots[1] + 1, beat };
    const last = moments.at(-1);
    if (!last || last.top !== m.top || last.bottom !== m.bottom || last.beat !== m.beat) {
      moments.push(m);
      states.push(slots);
    }
  }
  return { host, c, info, moments, states, labels, bars: p.measures };
}

/** The smallest bar count that draws `n` systems in this configuration (3 to 60 bars), or null. */
function barsForSystems(config: Config, n: number, pickup: boolean): number | null {
  for (let bars = 3; bars <= 60; bars++) {
    const { c } = frame();
    const p = syntheticPiece(bars, { pickup });
    const count = c.layout(p, config.args, notation.tickablesPerBar(p)).systemCount;
    if (count === n) return bars;
    if (count > n) return null;
  }
  return null;
}

describe('the reading order of a take that pages', () => {
  it('1280x800, 5 systems, no pickup: 1 above 2, the beat line skips down, then 3 above 4, then 5 alone on top', () => {
    const bars = barsForSystems(CONFIGS[0]!, 5, false)!;
    const { moments } = playTake(CONFIGS[0]!, bars, false);
    expect(moments).toEqual([
      { top: 1, bottom: 2, beat: 0 },
      { top: 1, bottom: 2, beat: 1 },
      { top: 3, bottom: 4, beat: 0 },
      { top: 3, bottom: 4, beat: 1 },
      { top: 5, bottom: null, beat: 0 },
    ]);
  });

  it('1280x800, 4 systems with a pickup: the same order, and the pickup line is line 1', () => {
    const bars = barsForSystems(CONFIGS[0]!, 4, true)!;
    const { moments } = playTake(CONFIGS[0]!, bars, true);
    expect(moments).toEqual([
      { top: 1, bottom: 2, beat: 0 },
      { top: 1, bottom: 2, beat: 1 },
      { top: 3, bottom: 4, beat: 0 },
      { top: 3, bottom: 4, beat: 1 },
    ]);
  });

  for (const config of CONFIGS)
    for (const pickup of [false, true])
      for (let n = 3; n <= 7; n++) {
        const bars = barsForSystems(config, n, pickup);
        if (bars === null) continue;
        it(`${config.name}, ${n} systems${pickup ? ', pickup' : ''}: pages of consecutive lines, the beat line only goes down or back to the top at a turn`, () => {
          const { moments, states, info, labels, bars: measures } = playTake(config, bars, pickup);
          const v = info.plan.slots;
          const turns = n > v;
          expect(info.pages.turns).toBe(turns);
          expect(info.pages.initialSlots).toEqual(Array.from({ length: Math.min(n, v) }, (_, i) => i));
          const seen = new Set<number>();
          states.forEach((slots, i) => {
            // Consecutive, in order, and a whole page: the first line is a multiple of the page size (v), or line 1.
            slots.forEach((s, k) => expect(s).toBe(slots[0]! + k));
            if (turns) expect(slots[0]! % v).toBe(0);
            expect(slots.length).toBe(Math.min(v, n - slots[0]!));
            slots.forEach((s) => seen.add(s));
            const m = moments[i]!;
            const prev = moments[i - 1];
            if (prev && prev.top === m.top) expect(m.beat, 'within a page the beat line goes down').toBeGreaterThan(prev.beat);
            // A turn lands the beat line on the top line.
            if (prev && prev.top !== m.top) expect(m.beat, 'after a turn the beat line is on the top line').toBe(0);
          });
          expect(seen.size).toBe(n);
          if (!turns) {
            // The whole piece fits: one page for the whole take, no turn and so no label.
            expect(new Set(states.map((x) => x.join()))).toHaveLength(1);
            expect(labels).toHaveLength(0);
            return;
          }
          // The label matches the lines on screen at every turn, and the labels tile the piece without a gap.
          expect(labels.map((l) => l.slots)).toEqual(states.filter((s, i) => i === 0 || s.join() !== states[i - 1]!.join()));
          labels.forEach((l, i) => {
            const sys = info.layout.systems.filter((s) => l.slots.includes(s.index));
            expect(l.bars.first).toBe(Math.min(...sys.map((s) => s.firstBar)));
            expect(l.bars.last).toBe(Math.max(...sys.map((s) => s.lastBar)));
            expect(l.bars.total).toBe(measures.at(-1)!.displayBar);
            if (i > 0) expect(l.bars.first).toBe(labels[i - 1]!.bars.last + 1);
          });
          expect(labels[0]!.bars.first).toBe(pickup ? 0 : 1);
          expect(labels.at(-1)!.bars.last).toBe(measures.at(-1)!.displayBar);
        });
      }

  it('turns instantly at the line break with reduced motion on and off, never animating', () => {
    const calls: unknown[] = [];
    (Element.prototype as unknown as { animate: unknown }).animate = () => {
      calls.push(1);
      return { cancel() {}, onfinish: null };
    };
    try {
      const bars = barsForSystems(CONFIGS[0]!, 5, false)!;
      for (const rm of [true, false]) {
        const { moments } = playTake(CONFIGS[0]!, bars, false, rm);
        expect(moments.map((m) => `${m.top}/${m.bottom}`)).toEqual(['1/2', '1/2', '3/4', '3/4', '5/null']);
      }
      expect(calls).toHaveLength(0);
    } finally {
      delete (Element.prototype as unknown as { animate?: unknown }).animate;
    }
  });

  it('does not page at all when the whole piece fits, or in the read-through', () => {
    const c = CONFIGS[2]!;
    const bars = barsForSystems(CONFIGS[0]!, 3, false)!;
    const { info, moments } = playTake(c, bars, false);
    expect(info.pages.turns).toBe(false);
    expect(new Set(moments.map((m) => `${m.top}/${m.bottom}`)).size).toBe(1);
    // The read-through draws its own plan: purposePlan leaves its lines alone, so a long piece there is not re-paged.
    const { c: read } = frame();
    const p = syntheticPiece(12);
    const r = read.layout(p, { ...CONFIGS[0]!.args, purpose: 'read' }, notation.tickablesPerBar(p));
    expect(r.plan.spPx).toBe(15);
  });
});
