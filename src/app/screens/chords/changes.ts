/**
 * "Play the changes": which stretches of a chart can be drilled and how long each chord lasts. Pure: no React, no DOM.
 * The notes themselves come from `guitar/changes.ts`.
 */
import type { ChordSymbol } from '../../../guitar/index.ts';
import type { DrillChord } from '../../../guitar/changes.ts';
import type { Row } from './model.ts';

/** The tempo a drill starts at, beats a minute. */
export const DRILL_BPM = 60;
/** The tempos a drill may be set to, beats a minute: the Metronome's range (`metronomeRange`). */
export const DRILL_BPM_MIN = 40;
export const DRILL_BPM_MAX = 176;

/** `v` as a drill tempo: a whole number inside the range (a number outside it is brought in), or null when it is not a number. */
export const clampDrillBpm = (v: number): number | null => (Number.isFinite(v) ? Math.min(DRILL_BPM_MAX, Math.max(DRILL_BPM_MIN, Math.round(v))) : null);
/** The most bars a drill covers at once; a longer chart is drilled a part at a time. */
export const MAX_SECTION_BARS = 8;
const BEATS_PER_BAR = 4;

/** One stretch of the chart to drill. */
export interface DrillSection {
  id: string;
  /** The chart's own bar numbers, from 1. */
  fromBar: number;
  toBar: number;
  chords: DrillChord[];
  beats: number;
}

interface Group {
  bar: number;
  system: number;
  chords: ChordSymbol[];
}

/** Beats of each of `n` chords sharing a bar of four: 4, 2 2, 1 1 2, 1 1 1 1 (a fifth chord or more get one beat each). */
export function barSplit(n: number): number[] {
  if (n <= 1) return [BEATS_PER_BAR];
  if (n === 2) return [2, 2];
  if (n === 3) return [1, 1, 2];
  return Array.from({ length: n }, () => 1);
}

/**
 * The parts of a chart that can be drilled, in order. Chords the app cannot read and N.C. are left out. A chord with no bar on
 * the page takes the bar after the one before. Chords that share a bar share its four beats; the last chord of a bar that
 * is followed by empty bars lasts one more bar. A chart of up to eight bars is one part; a longer one is cut at the ends of
 * its lines where it can be, and inside a line of more than eight bars every eight.
 */
export function drillSections(rows: readonly Row[]): DrillSection[] {
  const groups: Group[] = [];
  let bar = 0;
  for (const row of rows) {
    if (row.parsed?.kind !== 'chord') continue;
    bar = row.barNumber ?? bar + 1;
    const last = groups[groups.length - 1];
    if (last && last.bar === bar && last.system === row.chord.systemIndex) last.chords.push(row.parsed);
    else groups.push({ bar, system: row.chord.systemIndex, chords: [row.parsed] });
  }
  const timed = groups.map((g, i) => {
    const split = barSplit(g.chords.length);
    const next = groups[i + 1];
    const gap = next ? next.bar - g.bar - 1 : 0;
    const chords: DrillChord[] = g.chords.map((chord, k) => ({ chord, beats: split[k] ?? 1 }));
    if (gap > 0) chords[chords.length - 1]!.beats += BEATS_PER_BAR;
    const beats = chords.reduce((n, c) => n + c.beats, 0);
    return { group: g, chords, beats, bars: Math.ceil(beats / BEATS_PER_BAR) };
  });
  type Item = (typeof timed)[number];
  const sections: Item[][] = [];
  let current: Item[] = [];
  const barsOf = (items: readonly Item[]): number => items.reduce((n, i) => n + i.bars, 0);
  const flush = (): void => {
    if (current.length > 0) sections.push(current);
    current = [];
  };
  const lines = new Map<number, Item[]>();
  for (const t of timed) lines.set(t.group.system, [...(lines.get(t.group.system) ?? []), t]);
  for (const line of lines.values()) {
    if (barsOf(current) + barsOf(line) <= MAX_SECTION_BARS) {
      current.push(...line);
      continue;
    }
    flush();
    if (barsOf(line) <= MAX_SECTION_BARS) {
      current = [...line];
      continue;
    }
    for (const item of line) {
      if (barsOf(current) + item.bars > MAX_SECTION_BARS) flush();
      current.push(item);
    }
  }
  flush();
  return sections.map((items, i) => {
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const beats = items.reduce((n, t) => n + t.beats, 0);
    return { id: `${i}`, fromBar: first.group.bar, toBar: last.group.bar + last.bars - 1, chords: items.flatMap((t) => t.chords), beats };
  });
}
