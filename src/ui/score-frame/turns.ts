// Pure page-turn planning and timing for the score frame. A frame with v lines (slots) shows consecutive lines, the
// first above the second, as a page of music does: lines 1..v, then at the line break after the page's last line the
// frame turns to lines v+1..2v, and so on. The beat line goes down the page and returns to the top only at a turn;
// it never moves upward within a page and non-consecutive lines are never on screen together (owner's ruling,
// 2026-12-08, replacing the one-slot-at-a-time swaps of 04 §4.3). The slot assignment is a pure function of the
// playhead beat, which follows 01's audible clock, so turns land on the music, not on a wall-clock timer.

import type { Beats, PreparedExcerpt } from '../../core/types.ts';

/** WRAP_SWAP_FRACTION of layout-table.ts: a frame with room for one line only turns at 75% of the current line. */
const SINGLE_SLOT_TURN_FRACTION = 0.75;

/** One page turn: when the playhead enters `trigger.system`, wait `delayMs`, then the slots show `slots` (top first). */
export interface PageTurn {
  trigger: { system: number; delayMs: number };
  slots: number[];
}

export interface PageTurnPlan {
  /** True when there are more lines than slots. */
  turns: boolean;
  /** Lines in the slots at the start, top first. */
  initialSlots: number[];
  /** The turns in order. A last page with fewer lines than slots lists only those lines: the slots below stay empty. */
  pages: PageTurn[];
}

/**
 * The page-turn plan for `systemCount` lines (0-based) in `slots` slots. Pages hold `slots` consecutive lines and turn
 * exactly at the line break (delay 0), so the player never reads a line out of order. An odd last line goes on top of
 * its page with the slots below it empty: the beat line then starts at the top after every turn, as on the pages
 * before, instead of at the bottom of a page that repeats a line just played. A frame with room for one line turns
 * at 75% of each line (the owner's earlier ruling for very small windows).
 */
export function planPageTurns(systemCount: number, slots: number, systemDurationsMs: readonly number[]): PageTurnPlan {
  const N = systemCount;
  const v = Math.max(1, slots);
  const initialSlots = Array.from({ length: Math.min(N, v) }, (_, i) => i);
  if (N <= v) return { turns: false, initialSlots, pages: [] };
  const pages: PageTurn[] = [];
  if (v === 1) {
    for (let s = 0; s < N - 1; s++) {
      pages.push({ trigger: { system: s, delayMs: Math.round(SINGLE_SLOT_TURN_FRACTION * (systemDurationsMs[s] ?? 0)) }, slots: [s + 1] });
    }
    return { turns: true, initialSlots, pages };
  }
  for (let first = v; first < N; first += v) {
    pages.push({ trigger: { system: first, delayMs: 0 }, slots: Array.from({ length: Math.min(v, N - first) }, (_, i) => first + i) });
  }
  return { turns: true, initialSlots, pages };
}

/** Where each system starts and how long it lasts, in score beats (bar 1 beat 1 = 0; a pickup is negative). */
export interface SystemSpan {
  startBeat: Beats;
  beats: Beats;
}

/** Spans of the systems drawn with `barsPerSystem` (the pickup measure counts as one bar, as in notation). */
export function systemSpans(p: PreparedExcerpt, barsPerSystem: readonly number[]): SystemSpan[] {
  const unit = p.meter.countUnitTicks;
  const fullBar = p.meter.countsPerBar * unit;
  const ms = p.measures;
  const measureEnd = (i: number): number => (i + 1 < ms.length ? ms[i + 1]!.startTick : ms[i]!.startTick + (ms[i]!.isPickup ? p.pickupTicks : fullBar));
  const out: SystemSpan[] = [];
  let first = 0;
  for (const n of barsPerSystem) {
    const last = Math.min(ms.length, first + n) - 1;
    if (last < first) break;
    const startTick = ms[first]!.startTick;
    out.push({ startBeat: (startTick - p.pickupTicks) / unit, beats: (measureEnd(last) - startTick) / unit });
    first = last + 1;
  }
  return out;
}

/** Milliseconds per metronome beat at `bpm`. */
export function beatMs(bpm: number): number {
  if (!(bpm > 0) || !Number.isFinite(bpm)) throw new RangeError(`bpm must be positive, got ${bpm}`);
  return 60000 / bpm;
}

/** `systemDurationsMs` for `planSwaps`. */
export function systemDurationsMs(spans: readonly SystemSpan[], bpm: number): number[] {
  const m = beatMs(bpm);
  return spans.map((s) => s.beats * m);
}

/** One page turn with the score beat at which it is due. */
export interface TimedTurn {
  slots: number[];
  dueBeat: Beats;
}

/** Each turn's due beat: the start of its trigger system plus `delayMs` at the take tempo. Order is kept. */
export function timeTurns(plan: PageTurnPlan, spans: readonly SystemSpan[], bpm: number): TimedTurn[] {
  const m = beatMs(bpm);
  return plan.pages.map((t) => ({
    slots: t.slots,
    dueBeat: (spans[t.trigger.system]?.startBeat ?? 0) + t.trigger.delayMs / m,
  }));
}

/** Lines in the slots when the playhead is at `beat` (null: before the take, the first page). Top first. */
export function slotsAtBeat(plan: PageTurnPlan, turns: readonly TimedTurn[], beat: Beats | null): number[] {
  let state = plan.initialSlots;
  if (beat === null) return state.slice();
  for (const t of turns) {
    if (t.dueBeat > beat + 1e-9) break;
    state = t.slots;
  }
  return state.slice();
}

/** The system the beat falls in (clamped to the first and last system). */
export function systemAtBeat(spans: readonly SystemSpan[], beat: Beats): number {
  let s = 0;
  for (let i = 1; i < spans.length; i++) if (beat >= spans[i]!.startBeat - 1e-9) s = i;
  return s;
}

/** 04 §4.4: one uniform scale for a frozen frame, `min(newW / oldW, newH / oldH)`. */
export function frozenScale(frozen: { width: number; height: number }, now: { width: number; height: number }): number {
  if (!(frozen.width > 0) || !(frozen.height > 0)) return 1;
  const s = Math.min(now.width / frozen.width, now.height / frozen.height);
  return Number.isFinite(s) && s > 0 ? s : 1;
}

/** True when a resize flipped portrait and landscape (a rotation; 04 §4.4 cancels a count-in on it). */
export function orientationChanged(a: { width: number; height: number }, b: { width: number; height: number }): boolean {
  return a.width > a.height !== b.width > b.height;
}
