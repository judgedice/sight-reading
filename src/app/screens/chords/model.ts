/**
 * Guitar chords: the pure model behind the screens. Chart documents in, rows and plans out; no React, no DOM.
 * Chord symbols and fingerings come from `src/guitar/`; the reader's output arrives through `reader.ts`.
 */
import {
  describeVoicing,
  formatChordSymbol,
  isParseError,
  parseChordSymbol,
  planFingerings,
  rankChordSymbols,
  spokenChordName,
  type ParsedChord,
  type Plan,
  type PlanStep,
  type SpellLead,
  type Voicing,
} from '../../../guitar/index.ts';
import type { ChartBox, ChartChord, ChartDoc, ChartProfile, ChartReharmRule, ChartSymbolStyle, ChartSystem } from '../../../store/charts.ts';
import { CHART_SCHEMA_VERSION } from '../../../store/charts.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import type { ReadResult } from './reader.ts';

/** Below this the reader's own flag applies: the box is drawn as unsure. Mirrors `LOW_CONFIDENCE` in src/chordsheet. */
export const UNSURE_BELOW = 0.6;
/** Shapes offered per chord besides the chosen one. */
export const ALTERNATIVES = 6;

export type Parsed = { ok: true; chord: ParsedChord; plain: string } | { ok: false; message: string };

/** Parses typed text. An empty string is an error with no message to show. */
export function parseSymbol(text: string): Parsed {
  const t = text.trim();
  if (t === '') return { ok: false, message: '' };
  const r = parseChordSymbol(t);
  if (isParseError(r)) return { ok: false, message: r.message };
  return { ok: true, chord: r, plain: r.symbol };
}

export function symbolDisplay(plain: string, style: ChartSymbolStyle): string {
  const p = parseSymbol(plain);
  return p.ok ? formatChordSymbol(p.chord, style) : plain;
}

/** Up to three corrections for text that is not a chord. */
export function didYouMean(text: string, style: ChartSymbolStyle): { plain: string; display: string }[] {
  if (text.trim() === '') return [];
  return rankChordSymbols(text.trim(), 3).map((s) => ({ plain: s.chord.symbol, display: formatChordSymbol(s.chord, style) }));
}

// ---- typed entry -----------------------------------------------------------------------------------

export interface TypedChord {
  plain: string;
  /** Line of the typed text, from 0. */
  line: number;
  /** Bar inside the line, from 0, or null when the text has no barlines at all. */
  bar: number | null;
}
export interface TypedProblem {
  token: string;
  message: string;
}

/** "Em7b5 A7 | Cm7 F7" to chords with their line and bar. Spaces and commas separate chords, "|" a barline, a new line a new line. */
export function parseTyped(text: string): { chords: TypedChord[]; problems: TypedProblem[] } {
  const chords: TypedChord[] = [];
  const problems: TypedProblem[] = [];
  const hasBars = text.includes('|');
  text.split(/\r?\n/).forEach((lineText, line) => {
    let bar = 0;
    for (const raw of lineText.replace(/\|/g, ' | ').split(/[\s,]+/)) {
      if (raw === '') continue;
      if (raw === '|') {
        bar += 1;
        continue;
      }
      const p = parseSymbol(raw);
      if (p.ok) chords.push({ plain: p.plain, line, bar: hasBars ? bar : null });
      else problems.push({ token: raw, message: p.message });
    }
  });
  // A line that began or ended with a barline would otherwise count an empty bar: renumber the bars that hold chords.
  const out: TypedChord[] = [];
  const seen = new Map<number, number[]>();
  for (const c of chords) if (c.bar !== null) seen.set(c.line, [...new Set([...(seen.get(c.line) ?? []), c.bar])].sort((a, b) => a - b));
  for (const c of chords) out.push(c.bar === null ? c : { ...c, bar: (seen.get(c.line) ?? []).indexOf(c.bar) });
  return { chords: out, problems };
}

// ---- documents -------------------------------------------------------------------------------------

export interface NewChartInput {
  id: string;
  title: string;
  now: string;
}

export function emptyChart({ id, title, now }: NewChartInput): ChartDoc {
  return { schemaVersion: CHART_SCHEMA_VERSION, id, title, createdAt: now, updatedAt: now, profile: 'comping', style: 'jazz', page: null, reading: 'typed', systems: [], chords: [], pins: {}, key: null, reharm: [], version: 'original' };
}

/** Typed chords appended to a chart: they start a new line when the chart already has chords. */
export function appendTyped(doc: ChartDoc, typed: readonly TypedChord[], newId: () => string): ChartDoc {
  const nextLine = doc.chords.length === 0 ? 0 : Math.max(...doc.chords.map((c) => c.systemIndex)) + 1;
  const added: ChartChord[] = typed.map((t) => ({ id: newId(), symbol: t.plain, systemIndex: nextLine + t.line, barIndex: t.bar, box: null, confidence: null, raw: '', suggestions: [] }));
  return { ...doc, chords: [...doc.chords, ...added] };
}

/** The symbol style of a sheet, from what the reader committed to: marks such as Δ, ø and C-7 mean lead-sheet style, words such as maj7 and m7 mean typed. */
export function inferStyle(reading: ReadResult): ChartSymbolStyle {
  const shown = reading.chords.flatMap((c) => (c.chosen ? [c.chosen] : []));
  if (shown.some((s) => /[ΔøØ°♭♯^]|[A-G][b#]?-/.test(s))) return 'jazz';
  if (shown.some((s) => /maj|min|dim|aug|sus|m\d|[A-G][b#]/.test(s))) return 'plain';
  return 'jazz';
}

/** A chart's chords and layout from a reading, in reading order. A symbol the reader would not commit to stays empty. */
export function applyReading(doc: ChartDoc, reading: ReadResult): ChartDoc {
  const chords: ChartChord[] = [...reading.chords]
    .sort((a, b) => a.systemIndex - b.systemIndex || a.box.x - b.box.x)
    .map((c) => {
      const p = c.chosen === null ? null : parseSymbol(c.chosen);
      return {
        id: c.id,
        symbol: p && p.ok ? p.plain : '',
        systemIndex: c.systemIndex,
        barIndex: c.barIndex,
        box: { ...c.box },
        confidence: p && p.ok ? c.confidence : Math.min(c.confidence, UNSURE_BELOW - 0.01),
        raw: c.raw,
        suggestions: c.suggestions.map((s) => ({ ...s })),
      };
    });
  const systems: ChartSystem[] = reading.systems.map((s) => ({ index: s.index, band: { ...s.band }, barlines: [...s.barlines], firstBar: s.firstBar }));
  const marked = reading.tempo ?? null;
  return { ...doc, chords, systems, style: inferStyle(reading), reading: chords.length === 0 ? 'empty' : 'done', pins: {}, ...(marked !== null && Number.isFinite(marked) && marked > 0 ? { tempo: Math.round(marked) } : {}) };
}

export function isUnsure(c: ChartChord): boolean {
  return c.symbol === '' || (c.confidence !== null && c.confidence < UNSURE_BELOW);
}

// ---- rows and plan ---------------------------------------------------------------------------------

export interface Row {
  chord: ChartChord;
  /** Place in the list, from 1. */
  number: number;
  parsed: ParsedChord | null;
  display: string;
  spoken: string;
  /** Bar number on the sheet (from 1), or null when the bar is not known. */
  barNumber: number | null;
  step: PlanStep | null;
  pinned: boolean;
  unsure: boolean;
  /** Beats the chord lasts, set only in a version with kept substitutions; the chart itself shares each bar between its chords. */
  beats?: number;
  /** The rule that put this chord here, in a version with kept substitutions. */
  reharm?: ChartReharmRule;
  /** For a chord a substitution put in: the chord it leads to and how far above it this one stands, so it is spelled from its target. */
  lead?: SpellLead;
}

export interface ChartPlan {
  plan: Plan;
  rows: Row[];
}

/** First bar number of each line: the reader's count when it has one, else the bars of the lines before it. */
export function firstBars(doc: ChartDoc): Map<number, number> {
  const lines = [...new Set([...doc.chords.map((c) => c.systemIndex), ...doc.systems.map((s) => s.index)])].sort((a, b) => a - b);
  const out = new Map<number, number>();
  let next = 1;
  for (const line of lines) {
    const known = doc.systems.find((s) => s.index === line)?.firstBar;
    const start = known ?? next;
    out.set(line, start);
    const bars = doc.chords.filter((c) => c.systemIndex === line && c.barIndex !== null).map((c) => (c.barIndex as number) + 1);
    next = start + (bars.length > 0 ? Math.max(...bars) : 0);
  }
  return out;
}

export function buildPlan(doc: ChartDoc): ChartPlan {
  const starts = firstBars(doc);
  const parsedAll = doc.chords.map((c) => (c.symbol === '' ? null : parseSymbol(c.symbol)));
  const playable: { i: number; chord: ParsedChord }[] = [];
  parsedAll.forEach((p, i) => {
    if (p && p.ok) playable.push({ i, chord: p.chord });
  });
  const pins: Record<number, string> = {};
  playable.forEach((p, k) => {
    const pin = doc.pins[doc.chords[p.i]!.id];
    if (pin !== undefined) pins[k] = pin;
  });
  const plan = planFingerings(
    playable.map((p) => p.chord),
    // One shape for a chord that comes back later in the tune: fewer shapes to learn for a few frets of travel.
    { profile: doc.profile, pins, alternatives: ALTERNATIVES, repeats: 'same' },
  );
  const stepOf = new Map<number, PlanStep>();
  playable.forEach((p, k) => stepOf.set(p.i, plan.steps[k]!));
  const rows: Row[] = doc.chords.map((chord, i) => {
    const p = parsedAll[i];
    const parsed = p && p.ok ? p.chord : null;
    const start = starts.get(chord.systemIndex);
    const step = stepOf.get(i) ?? null;
    return {
      chord,
      number: i + 1,
      parsed,
      display: parsed ? formatChordSymbol(parsed, doc.style) : '',
      spoken: parsed ? spokenChordName(parsed) : '',
      barNumber: chord.barIndex !== null && start !== undefined ? start + chord.barIndex : null,
      step,
      pinned: step?.pinned === true,
      unsure: isUnsure(chord),
    };
  });
  return { plan, rows };
}

/** The accessible name of a chord on the page: "Chord 5, B flat major 7, bar 8". */
export function rowName(row: Row, t: (key: 'box' | 'boxNoBar' | 'boxEmpty', vars: Record<string, string | number>) => string): string {
  if (!row.parsed) return t('boxEmpty', { n: row.number });
  if (row.barNumber === null) return t('boxNoBar', { n: row.number, name: row.spoken });
  return t('box', { n: row.number, name: row.spoken, bar: row.barNumber });
}

/** A slot with no chord in it (the reader found a place for one and committed to nothing). It is not a chord to show, play or drill. */
export const isEmptySlot = (row: Row): boolean => row.chord.symbol.trim() === '';

/** What stands where a chord box would be: "No chord is played." for N.C., else the reason there is no shape. */
export function noShapeText(row: Row): string {
  if (!row.parsed) return isEmptySlot(row) ? chordsCopy('chords.row.emptyNote') : chordsCopy('chords.tones.unreadable');
  return row.parsed.kind === 'no-chord' ? chordsCopy('chords.diagram.noChord') : chordsCopy('chords.chart.noShape');
}

/** The text alternative of a chord diagram: the frets, the fingers, the chord in words, the family and the position. */
export function voicingText(voicing: Voicing, chord: ParsedChord): string {
  return describeVoicing(voicing, chord);
}

// ---- editing ---------------------------------------------------------------------------------------

const touch = (doc: ChartDoc, now: string, patch: Partial<ChartDoc>): ChartDoc => ({ ...doc, ...patch, updatedAt: now });

export function setSymbol(doc: ChartDoc, id: string, plain: string, now: string): ChartDoc {
  const pins = { ...doc.pins };
  const old = doc.chords.find((c) => c.id === id);
  // A shape chosen for the old symbol means nothing for the new one.
  if (old && old.symbol !== plain) delete pins[id];
  return touch(doc, now, { chords: doc.chords.map((c) => (c.id === id ? { ...c, symbol: plain, confidence: null } : c)), pins });
}

export function removeChord(doc: ChartDoc, id: string, now: string): ChartDoc {
  const pins = { ...doc.pins };
  delete pins[id];
  return touch(doc, now, { chords: doc.chords.filter((c) => c.id !== id), pins });
}

/** Moves a chord one place earlier or later. The places on the sheet (line and bar) stay where they are; the chord takes the other's. */
export function moveChord(doc: ChartDoc, id: string, delta: -1 | 1, now: string): ChartDoc {
  const i = doc.chords.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= doc.chords.length) return doc;
  const chords = [...doc.chords];
  const a = chords[i]!;
  const b = chords[j]!;
  chords[i] = { ...b, systemIndex: a.systemIndex, barIndex: a.barIndex };
  chords[j] = { ...a, systemIndex: b.systemIndex, barIndex: b.barIndex };
  return touch(doc, now, { chords });
}

export function insertChord(doc: ChartDoc, chord: ChartChord, at: number, now: string): ChartDoc {
  const chords = [...doc.chords];
  chords.splice(Math.max(0, Math.min(at, chords.length)), 0, chord);
  return touch(doc, now, { chords });
}

export function pinShape(doc: ChartDoc, id: string, voicingId: string, now: string): ChartDoc {
  return touch(doc, now, { pins: { ...doc.pins, [id]: voicingId } });
}

export function unpinShape(doc: ChartDoc, id: string, now: string): ChartDoc {
  const pins = { ...doc.pins };
  delete pins[id];
  return touch(doc, now, { pins });
}

export const setProfile = (doc: ChartDoc, profile: ChartProfile, now: string): ChartDoc => touch(doc, now, { profile });
export const setStyle = (doc: ChartDoc, style: ChartSymbolStyle, now: string): ChartDoc => touch(doc, now, { style });
export const setTitle = (doc: ChartDoc, title: string, now: string): ChartDoc => touch(doc, now, { title });

/** Where a new chord goes when the player taps the page at (x, y): the nearest line, the bar under the tap and the place in the list. */
export function placeOnPage(doc: ChartDoc, x: number, y: number): { systemIndex: number; barIndex: number | null; at: number; box: ChartBox } {
  const systems = doc.systems;
  let systemIndex = 0;
  if (systems.length > 0) {
    let best = Infinity;
    for (const s of systems) {
      const cy = s.band.y + s.band.h / 2;
      const d = Math.abs(cy - y);
      if (d < best) {
        best = d;
        systemIndex = s.index;
      }
    }
  }
  const system = systems.find((s) => s.index === systemIndex);
  const known = doc.chords.some((c) => c.systemIndex === systemIndex && c.barIndex !== null);
  const barIndex = system && system.barlines.length > 0 ? system.barlines.filter((b) => b < x).length : known ? 0 : null;
  const boxed = doc.chords.filter((c) => c.box);
  const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
  const w = boxed.length > 0 ? median(boxed.map((c) => c.box!.w)) : (doc.page?.width ?? 1000) * 0.05;
  const h = boxed.length > 0 ? median(boxed.map((c) => c.box!.h)) : (doc.page?.height ?? 1000) * 0.025;
  const box = { x: x - w / 2, y: y - h / 2, w, h };
  // After the last chord of this line that starts left of the tap; else before the first chord of a later line.
  let at = 0;
  doc.chords.forEach((c, i) => {
    const before = c.systemIndex < systemIndex || (c.systemIndex === systemIndex && (c.box ? c.box.x + c.box.w / 2 <= x : true));
    if (before) at = i + 1;
  });
  return { systemIndex, barIndex, at, box };
}

// ---- grouping for the chart view -------------------------------------------------------------------

export interface Cell {
  key: string;
  systemIndex: number;
  barNumber: number | null;
  rows: Row[];
}

/** Bars (or single chords where a bar is not known) in reading order: the cells of the chart grid. */
export function cells(rows: readonly Row[]): Cell[] {
  const out: Cell[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (row.chord.barIndex !== null && last && last.systemIndex === row.chord.systemIndex && last.barNumber === row.barNumber) {
      last.rows.push(row);
    } else {
      out.push({ key: `${row.chord.systemIndex}:${row.chord.barIndex ?? 'c'}:${row.number}`, systemIndex: row.chord.systemIndex, barNumber: row.chord.barIndex === null ? null : row.barNumber, rows: [row] });
    }
  }
  return out;
}

/** The rows of each line of the sheet, for the list. */
export function lines(rows: readonly Row[]): { systemIndex: number; rows: Row[] }[] {
  const out: { systemIndex: number; rows: Row[] }[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.systemIndex === row.chord.systemIndex) last.rows.push(row);
    else out.push({ systemIndex: row.chord.systemIndex, rows: [row] });
  }
  return out;
}

export function defaultTitle(fileName: string | null, fallback: string): string {
  if (fileName === null) return fallback;
  const base = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, '').trim();
  return base === '' ? fallback : base;
}
