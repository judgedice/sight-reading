/**
 * Reharmonize (roadmap item 5): the chart side of the four rules in `guitar/reharm.ts`. Pure: no React, no DOM.
 *
 * A chart keeps its own chords untouched. A kept substitution is a small record beside them (`ChartDoc.reharm`) that
 * stands for one chord of the chart; the reharmonized version is worked out from the two each time. A kept
 * substitution that no longer fits the chart (its chord was edited, moved, removed or changed length, or the chord it
 * leads to changed) is not applied and is listed as out of date, so the player can remove it.
 */
import { blockChord, inferKey, keyTonicName, leadInterval, suggestReharm, tonicPc, type SpellLead, type ChordSymbol, type KeyMode, type ReharmKey, type ReharmSuggestion } from '../../../guitar/index.ts';
import type { ChartChord, ChartDoc, ChartKey, ChartReharm, ChartVersion } from '../../../store/charts.ts';
import { timedRows, type TimedRow } from './changes.ts';
import { buildPlan, parseSymbol, type ChartPlan, type Row } from './model.ts';

/** The most bars the panel opens on. */
export const DEFAULT_RANGE_BARS = 8;

// ---- the key ---------------------------------------------------------------------------------------

export interface ChartKeyInfo {
  /** The key the rules use, or null when it is neither set nor clear from the chords. */
  key: ReharmKey | null;
  /** Where it came from: the player set it, the app worked it out, or it is not known. */
  source: 'player' | 'inferred' | 'unknown';
}

/** The key of a chart: the one the player set, else a guess from the chords. */
export function chartKeyOf(doc: ChartDoc, timeline: readonly TimedRow[]): ChartKeyInfo {
  const set = doc.key ? tonicPc(doc.key.tonic) : null;
  if (doc.key && set !== null) return { key: { tonic: set, mode: doc.key.mode }, source: 'player' };
  const guess = inferKey(timeline);
  return guess ? { key: { tonic: guess.tonic, mode: guess.mode }, source: 'inferred' } : { key: null, source: 'unknown' };
}

/** A key as the chart stores it. */
export const storedKey = (key: ReharmKey): ChartKey => ({ tonic: keyTonicName(key), mode: key.mode });

/** The 24 keys, major then minor, each from C upwards. */
export const ALL_KEYS: readonly ReharmKey[] = (['major', 'minor'] as const).flatMap((mode: KeyMode) => Array.from({ length: 12 }, (_, tonic) => ({ tonic, mode })));

export const keyId = (key: ReharmKey): string => `${key.tonic}:${key.mode}`;

/** The tonic of a key as the player's instrument writes it: concert B flat major is G major for an alto saxophone. */
export function writtenTonic(key: ReharmKey, writtenChromatic: number): string {
  return keyTonicName({ tonic: (((key.tonic + writtenChromatic) % 12) + 12) % 12, mode: key.mode });
}

// ---- kept substitutions ----------------------------------------------------------------------------

export interface KeptState {
  /** Timeline index to the kept substitution standing there. */
  applied: Map<number, AppliedReharm>;
  /** Kept substitutions that no longer fit the chart. */
  stale: ChartReharm[];
}

export interface AppliedReharm {
  kept: ChartReharm;
  /** The new chords, parsed. */
  chords: { chord: ChordSymbol; beats: number }[];
  /** Timeline index of the chord the new chords lead to, or null. */
  target: number | null;
  /** True when the first new chord is not the chart's own chord. */
  changesHead: boolean;
}

interface Touch {
  at: number;
  target: number | null;
  changesHead: boolean;
}

/**
 * True when a substitution would collide with one already applied: the same chord, a target that an applied
 * substitution has replaced, or replacing a chord that an applied substitution leads to.
 */
function collides(applied: ReadonlyMap<number, AppliedReharm>, s: Touch): boolean {
  if (applied.has(s.at)) return true;
  if (s.target !== null && applied.get(s.target)?.changesHead === true) return true;
  if (s.changesHead) for (const a of applied.values()) if (a.target === s.at) return true;
  return false;
}

/** Which kept substitutions still fit the chart, and where. */
export function resolveKept(timeline: readonly TimedRow[], kept: readonly ChartReharm[]): KeptState {
  const applied = new Map<number, AppliedReharm>();
  const stale: ChartReharm[] = [];
  for (const k of kept) {
    const at = timeline.findIndex((t) => t.row.chord.id === k.from.id);
    const here = timeline[at];
    const chords: AppliedReharm['chords'] = [];
    for (const c of k.to) {
      const p = parseSymbol(c.symbol);
      if (p.ok && p.chord.kind === 'chord') chords.push({ chord: p.chord, beats: c.beats });
    }
    let fits = here !== undefined && here.chord.symbol === k.from.symbol && here.beats === k.from.beats && chords.length === k.to.length;
    let target: number | null = null;
    if (fits && k.target) {
      const next = timeline[at + 1];
      fits = next !== undefined && !next.breakBefore && next.row.chord.id === k.target.id && next.chord.symbol === k.target.symbol;
      target = at + 1;
    }
    const touch: Touch = { at, target, changesHead: k.to[0]?.symbol !== k.from.symbol };
    if (!fits || collides(applied, touch)) stale.push(k);
    else applied.set(at, { kept: k, chords, target, changesHead: touch.changesHead });
  }
  return { applied, stale };
}

/** What the `k`th new chord of a kept substitution is spelled from: the chord it leads to, or undefined when it has none. */
export function leadOf(timeline: readonly TimedRow[], a: { rule: ChartReharm['rule']; target: number | null }, k: number): SpellLead | undefined {
  const by = leadInterval(a.rule, k);
  const target = a.target === null ? undefined : timeline[a.target];
  return by && target ? { target: target.chord, by } : undefined;
}

/** The suggestions the rules have for the chart that can still be kept beside what is kept already. */
export function offered(timeline: readonly TimedRow[], key: ReharmKey | null, applied: ReadonlyMap<number, AppliedReharm>): ReharmSuggestion[] {
  return suggestReharm(timeline, key).filter((s) => !collides(applied, s));
}

/** A stable name for a suggestion, for keys and for "which one is being tried". */
export const suggestionId = (s: ReharmSuggestion): string => `${s.rule}@${s.at}:${s.with.map((c) => `${c.chord.symbol}*${c.beats}`).join(',')}`;

const touch = (doc: ChartDoc, now: string, patch: Partial<ChartDoc>): ChartDoc => ({ ...doc, ...patch, updatedAt: now });

/** Keeps a suggestion in the chart and shows the reharmonized version. The chart's own chords are not changed. */
export function keepSuggestion(doc: ChartDoc, timeline: readonly TimedRow[], s: ReharmSuggestion, id: string, now: string): ChartDoc {
  const from = timeline[s.at];
  if (!from) return doc;
  const target = s.target === null ? undefined : timeline[s.target];
  const kept: ChartReharm = {
    id,
    rule: s.rule,
    from: { id: from.row.chord.id, symbol: from.chord.symbol, beats: from.beats, bar: from.bar },
    target: target ? { id: target.row.chord.id, symbol: target.chord.symbol } : null,
    to: s.with.map((c) => ({ symbol: c.chord.symbol, beats: c.beats })),
  };
  return touch(doc, now, { reharm: [...doc.reharm, kept], version: 'reharm' });
}

/** Removes a kept substitution. With none left the chart shows its original again. */
export function removeKept(doc: ChartDoc, id: string, now: string): ChartDoc {
  const reharm = doc.reharm.filter((k) => k.id !== id);
  if (reharm.length === doc.reharm.length) return doc;
  return touch(doc, now, { reharm, version: reharm.length === 0 ? 'original' : doc.version });
}

export const setChartKey = (doc: ChartDoc, key: ChartKey | null, now: string): ChartDoc => touch(doc, now, { key });
export const setVersion = (doc: ChartDoc, version: ChartVersion, now: string): ChartDoc => (doc.version === version ? doc : touch(doc, now, { version }));

// ---- the reharmonized version ----------------------------------------------------------------------

export interface ReharmVersion {
  /** The chart's rows with the kept substitutions in place; every chord row says how many beats it lasts. */
  rows: Row[];
  plan: ChartPlan['plan'];
  kept: KeptState;
}

/**
 * The reharmonized version of a chart: its chords with each fitting kept substitution in place of the chord it stands
 * for. A chord that stays (the shortened chord before an inserted dominant) keeps its id and so its chosen shape.
 */
export function reharmVersion(doc: ChartDoc, original: readonly Row[]): ReharmVersion {
  const timeline = timedRows(original);
  const kept = resolveKept(timeline, doc.reharm);
  const beats = new Map<string, number>();
  const rules = new Map<string, ChartReharm['rule']>();
  const leads = new Map<string, SpellLead>();
  const at = new Map<string, number>();
  timeline.forEach((t, i) => {
    beats.set(t.row.chord.id, t.beats);
    at.set(t.row.chord.id, i);
  });
  const chords: ChartChord[] = doc.chords.flatMap((c): ChartChord[] => {
    const i = at.get(c.id);
    const a = i === undefined ? undefined : kept.applied.get(i);
    if (!a) return [c];
    let elapsed = 0;
    return a.chords.map((n, k): ChartChord => {
      const stays = k === 0 && !a.changesHead;
      const id = stays ? c.id : `${a.kept.id}.${k}`;
      // A chord lasts more than a bar only when it is held over empty bars: new chords that start there are shown there.
      const barIndex = c.barIndex === null ? null : c.barIndex + Math.floor(elapsed / 4);
      elapsed += n.beats;
      beats.set(id, n.beats);
      if (!stays) rules.set(id, a.kept.rule);
      const lead = leadOf(timeline, { rule: a.kept.rule, target: a.target }, k);
      if (lead && !stays) leads.set(id, lead);
      return stays ? { ...c } : { id, symbol: n.chord.symbol, systemIndex: c.systemIndex, barIndex, box: null, confidence: null, raw: '', suggestions: [] };
    });
  });
  const built = buildPlan({ ...doc, chords });
  const rows = built.rows.map((r): Row => {
    const b = beats.get(r.chord.id);
    const rule = rules.get(r.chord.id);
    const lead = leads.get(r.chord.id);
    return { ...r, ...(b !== undefined ? { beats: b } : {}), ...(rule ? { reharm: rule } : {}), ...(lead ? { lead } : {}) };
  });
  return { rows, plan: built.plan, kept };
}

// ---- the panel: a bar range, the two progressions, block chords ---------------------------------------

/** One chord of a progression as the panel shows and plays it. */
export interface StripChord {
  chord: ChordSymbol;
  beats: number;
  /** The bar of the chart it starts in. */
  bar: number;
  /** The rule that put it here, or null for one of the chart's own chords. */
  rule: ChartReharm['rule'] | null;
  /** True when it comes from the suggestion being tried, not from a kept one. */
  trying: boolean;
  /** What a new chord is spelled from (the chord it leads to), when it has one. */
  lead?: SpellLead;
}

/** The bar numbers of the chart that hold a chord, in order. */
export const chartBars = (timeline: readonly TimedRow[]): number[] => [...new Set(timeline.map((t) => t.bar))].sort((a, b) => a - b);

/** Timeline indexes of the chords that start in bars `from` to `to`. */
export function rangeIndexes(timeline: readonly TimedRow[], from: number, to: number): number[] {
  const out: number[] = [];
  timeline.forEach((t, i) => {
    if (t.bar >= from && t.bar <= to) out.push(i);
  });
  return out;
}

/** The chart's own chords in the range. */
export function originalStrip(timeline: readonly TimedRow[], indexes: readonly number[]): StripChord[] {
  return indexes.map((i) => ({ chord: timeline[i]!.chord, beats: timeline[i]!.beats, bar: timeline[i]!.bar, rule: null, trying: false }));
}

/** The range with the kept substitutions in place and, when one is being tried, that suggestion too. */
export function newStrip(timeline: readonly TimedRow[], indexes: readonly number[], applied: ReadonlyMap<number, AppliedReharm>, trying: ReharmSuggestion | null): StripChord[] {
  return indexes.flatMap((i): StripChord[] => {
    const t = timeline[i]!;
    const a = applied.get(i);
    const swap = a ? { chords: a.chords, rule: a.kept.rule, changesHead: a.changesHead, trying: false, target: a.target } : trying && trying.at === i ? { chords: trying.with, rule: trying.rule, changesHead: trying.changesHead, trying: true, target: trying.target } : null;
    if (!swap) return [{ chord: t.chord, beats: t.beats, bar: t.bar, rule: null, trying: false }];
    return swap.chords.map((c, k): StripChord => {
      const own = k === 0 && !swap.changesHead;
      const lead = own ? undefined : leadOf(timeline, swap, k);
      return { chord: c.chord, beats: c.beats, bar: t.bar, rule: own ? null : swap.rule, trying: swap.trying && !own, ...(lead ? { lead } : {}) };
    });
  });
}

/** A strip as block chords for the piano sound: concert MIDI notes and beats. */
export const stripSound = (strip: readonly StripChord[]): { midis: number[]; beats: number }[] => strip.map((c) => ({ midis: blockChord(c.chord), beats: c.beats }));
