import { describe, expect, it } from 'vitest';
import { planLayout } from '../layout-table.ts';
import { purposePlan } from './controller.ts';

// A 1280 x 800 window: the try's frame is 696 px tall, less a 204 px cue zone and 40 px of margin, so 452 px for music.
// One system is 230 px at the try's staff space, so only 1.96 of them fit: QA found one line and 300 px of blank.
describe('a piece too long for the frame shows two lines at once', () => {
  const desk = (bars: number) => planLayout({ width: 1280, height: 800 }, { top: 0, bottom: 0 }, bars, undefined, 1136);

  it('steps the staff down a little so the current line and the next both show (10 bars, 3 or more systems)', () => {
    const b = desk(10);
    expect(b.barsPerSystem.length).toBeGreaterThanOrEqual(3);
    const p = purposePlan(b, 'take', 1280, 1136, 452);
    expect(p.slots).toBe(2);
    expect(p.systemHeightPx * 2).toBeLessThanOrEqual(452);
    expect(p.spPx).toBeGreaterThanOrEqual(b.row.spMinPx);
    // Only a little smaller than the take's staff space of 16.5.
    expect(p.spPx).toBeGreaterThan(16);
  });

  it('turns pages, so the beat line skips down, rather than leaving the second line out', () => {
    const b = desk(10);
    const p = purposePlan(b, 'take', 1280, 1136, 452);
    expect(b.barsPerSystem.length).toBeGreaterThan(p.slots);
  });

  it('shows two lines at 1280 x 720 and 1366 x 768 too', () => {
    // Frame heights: the viewport less the toolbar strip; cue zone max(7rem, 100dvh - 37.25rem); 40 px of margin.
    for (const [w, h, frame] of [
      [1280, 720, 720 - 104 - 124 - 40],
      [1366, 768, 768 - 104 - 172 - 40],
    ] as const) {
      const b = planLayout({ width: w, height: h }, { top: 0, bottom: 0 }, 10, undefined, w - 144);
      const p = purposePlan(b, 'take', w, w - 144, frame);
      expect(p.slots, `${w}x${h}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps one line where two do not fit even at the smallest staff', () => {
    expect(purposePlan(desk(10), 'take', 1280, 1136, 300).slots).toBe(1);
  });

  it('does not touch the read-through', () => {
    expect(purposePlan(desk(10), 'read', 1280, 1136, 452).spPx).toBe(15);
  });
});
