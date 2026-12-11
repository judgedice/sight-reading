/**
 * "Play the changes": which stretches of a chart can be drilled and how long each chord lasts. Pure: no React, no DOM.
 * The notes themselves come from `guitar/changes.ts`.
 */
import type { ChangesBackingChord } from '../../../core/types.ts';
import { blockChord, type ChordSymbol, type SpellLead } from '../../../guitar/index.ts';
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
  rows: (Row & { parsed: ChordSymbol })[];
  /** Per chord: something that is not a chord (N.C., a symbol the app cannot read) stands between it and the chord before. */
  breakBefore: boolean[];
}

/** Beats of each of `n` chords sharing a bar of four: 4, 2 2, 1 1 2, 1 1 1 1 (a fifth chord or more get one beat each). */
export function barSplit(n: number): number[] {
  if (n <= 1) return [BEATS_PER_BAR];
  if (n === 2) return [2, 2];
  if (n === 3) return [1, 1, 2];
  return Array.from({ length: n }, () => 1);
}

/** One chord of the chart with its length and the bar it starts in. */
export interface TimedRow {
  row: Row;
  chord: ChordSymbol;
  beats: number;
  bar: number;
  system: number;
  /** True when N.C. or a chord the app cannot read stands between this chord and the one before. */
  breakBefore: boolean;
  /** Set on a chord a kept substitution put in: what it is spelled from. */
  lead?: SpellLead;
}

interface TimedGroup {
  group: Group;
  chords: TimedRow[];
  beats: number;
  bars: number;
}

function timedGroups(rows: readonly Row[]): TimedGroup[] {
  const groups: Group[] = [];
  let bar = 0;
  let broken = false;
  for (const row of rows) {
    if (row.parsed?.kind !== 'chord') {
      broken = true;
      continue;
    }
    bar = row.barNumber ?? bar + 1;
    const last = groups[groups.length - 1];
    const chordRow = row as Row & { parsed: ChordSymbol };
    if (last && last.bar === bar && last.system === row.chord.systemIndex) {
      last.rows.push(chordRow);
      last.breakBefore.push(broken);
    } else groups.push({ bar, system: row.chord.systemIndex, rows: [chordRow], breakBefore: [broken] });
    broken = false;
  }
  return groups.map((g, i) => {
    // A version with kept substitutions says how long each chord lasts; the chart itself shares the bar.
    const explicit = g.rows.every((r) => r.beats !== undefined);
    const split = barSplit(g.rows.length);
    const next = groups[i + 1];
    const gap = next ? next.bar - g.bar - 1 : 0;
    const chords: TimedRow[] = g.rows.map((row, k) => ({ row, chord: row.parsed, beats: explicit ? (row.beats as number) : (split[k] ?? 1), bar: g.bar, system: g.system, breakBefore: g.breakBefore[k] === true, ...(row.lead ? { lead: row.lead } : {}) }));
    if (gap > 0 && !explicit) chords[chords.length - 1]!.beats += BEATS_PER_BAR;
    const beats = chords.reduce((n, c) => n + c.beats, 0);
    return { group: g, chords, beats, bars: Math.ceil(beats / BEATS_PER_BAR) };
  });
}

/**
 * Every chord of a chart the app can read, in order, with its length in beats. Chords the app cannot read and N.C. are
 * left out. A chord with no bar on the page takes the bar after the one before. Chords that share a bar share its four
 * beats; the last chord of a bar that is followed by empty bars lasts one more bar. A row that carries its own `beats`
 * (a version with kept substitutions) keeps them.
 */
export function timedRows(rows: readonly Row[]): TimedRow[] {
  return timedGroups(rows).flatMap((g) => g.chords);
}

/**
 * The parts of a chart that can be drilled, in order, timed as `timedRows` times them. A chart of up to eight bars is
 * one part; a longer one is cut at the ends of its lines where it can be, and inside a line of more than eight bars
 * every eight.
 */
export function drillSections(rows: readonly Row[]): DrillSection[] {
  const timed = timedGroups(rows);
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
  return sections.map((items, i) => sectionOf(items, `${i}`));
}

function sectionOf(items: readonly TimedGroup[], id: string): DrillSection {
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const beats = items.reduce((n, t) => n + t.beats, 0);
  return { id, fromBar: first.group.bar, toBar: last.group.bar + last.bars - 1, chords: items.flatMap((t) => t.chords.map((c) => ({ chord: c.chord, beats: c.beats, ...(c.lead ? { lead: c.lead } : {}) }))), beats };
}

/** The bars a chord starts in, in order: the bars a range of the chart can begin and end at. */
export function drillBars(rows: readonly Row[]): number[] {
  return [...new Set(timedGroups(rows).map((g) => g.group.bar))].sort((a, b) => a - b);
}

/**
 * The part of the chart from the bar `from` to the bar `to` (both inclusive, by the bar a chord starts in), timed as
 * `drillSections` times it, or null when no chord starts there. A part never runs past `MAX_SECTION_BARS`: chords at its end
 * are left out until it fits.
 */
export function drillSectionFor(rows: readonly Row[], from: number, to: number): DrillSection | null {
  const items = timedGroups(rows).filter((g) => g.group.bar >= from && g.group.bar <= to);
  const length = (xs: readonly TimedGroup[]): number => (xs.length === 0 ? 0 : xs[xs.length - 1]!.group.bar + xs[xs.length - 1]!.bars - xs[0]!.group.bar);
  while (items.length > 1 && length(items) > MAX_SECTION_BARS) items.pop();
  return items.length === 0 ? null : sectionOf(items, `${from}-${to}`);
}

/**
 * A drill's chords as its backing (`ChangesRef.backing`): the same block chord "Hear" plays in Reharmonize
 * (`blockChord`), each at its place in the drill, in beats.
 */
export function chordBacking(chords: readonly { chord: ChordSymbol; beats: number }[]): ChangesBackingChord[] {
  const out: ChangesBackingChord[] = [];
  let beat = 0;
  for (const c of chords) {
    out.push({ midis: blockChord(c.chord), beat, beats: c.beats });
    beat += c.beats;
  }
  return out;
}
