// Test-only: a synthetic piece of `bars` full bars of quarter notes in 3/4 (or another meter), optionally with a
// one-beat pickup bar numbered 0, for the page-turn tests. Every bar is drawn, so a system holds as many bars as fit.
import type { PreparedEvent, PreparedExcerpt, PreparedMeasure, SpelledPitch, Step } from '../../core/types.ts';

const Q = 480;
const STEPS: Step[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

export function syntheticPiece(bars: number, opts: { pickup?: boolean; counts?: number } = {}): PreparedExcerpt {
  const counts = opts.counts ?? 3;
  const measures: PreparedMeasure[] = [];
  let tick = 0;
  let id = 0;
  let n = 0;
  const bar = (beats: number, index: number, displayBar: number, isPickup: boolean): void => {
    const start = tick;
    const events: PreparedEvent[] = [];
    for (let k = 0; k < beats; k++) {
      const p = { step: STEPS[(n++ * 2) % 7]!, alter: 0, octave: 4 } as SpelledPitch;
      events.push({ id: `e${++id}`, tick, dur: Q, kind: 'note', concertPitch: p, writtenPitch: p } as PreparedEvent);
      tick += Q;
    }
    measures.push({ index, isPickup, startTick: start, displayBar, events });
  };
  if (opts.pickup) bar(1, 0, 0, true);
  for (let i = 0; i < bars; i++) bar(counts, measures.length, i + 1, false);
  return {
    instrumentId: 'voice-baritone',
    excerptId: `synthetic-${bars}${opts.pickup ? 'p' : ''}`,
    meter: { beats: counts, beatType: 4, countUnitTicks: Q, countsPerBar: counts },
    pickupTicks: opts.pickup ? Q : 0,
    writtenKey: { fifths: 0, mode: 'major' },
    concertKey: { fifths: 0, mode: 'major' },
    clef: 'treble',
    measures,
    barRhythmLevel: measures.map(() => 1),
    selection: { settings: { bpm: 90 } },
  } as unknown as PreparedExcerpt;
}
