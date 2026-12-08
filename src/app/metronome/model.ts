/** The standalone metronome's pure rules: tempo limits, saved choices and tap tempo. */
import type { Configs, JsonValue } from '../../core/types.ts';


export const BEATS_OPTIONS: readonly number[] = [2, 3, 4, 5, 6];
export const DEFAULT_BPM = 80;
export const DEFAULT_BEATS = 4;

export interface MetronomePrefs {
  bpm: number;
  beatsPerBar: number;
  accent: boolean;
}

export interface TempoRange {
  min: number;
  max: number;
}

export const clampBpm = (v: number, r: TempoRange): number => Math.min(r.max, Math.max(r.min, Math.round(v)));

/** What `kv` held, or null when it is not a usable choice (never throws). */
export function parsePrefs(v: JsonValue | undefined, r: TempoRange): Partial<MetronomePrefs> | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, JsonValue>;
  const out: Partial<MetronomePrefs> = {};
  if (typeof o['bpm'] === 'number' && Number.isFinite(o['bpm'])) out.bpm = clampBpm(o['bpm'], r);
  if (typeof o['beatsPerBar'] === 'number' && BEATS_OPTIONS.includes(o['beatsPerBar'])) out.beatsPerBar = o['beatsPerBar'];
  if (typeof o['accent'] === 'boolean') out.accent = o['accent'];
  return out;
}

/** A pause this long between taps starts a new count. */
export const TAP_RESET_MS = 2000;
const TAP_KEEP = 6;

/** Taps so far (ms) with a new one added; an old run is dropped after a pause. */
export function addTap(taps: readonly number[], t: number): number[] {
  const last = taps[taps.length - 1];
  const kept = last !== undefined && t - last > TAP_RESET_MS ? [] : taps;
  return [...kept, t].slice(-TAP_KEEP);
}

/** The tempo the taps mean (mean gap), or null with fewer than two taps. */
export function tapBpm(taps: readonly number[], r: TempoRange): number | null {
  if (taps.length < 2) return null;
  const gap = ((taps[taps.length - 1] as number) - (taps[0] as number)) / (taps.length - 1);
  return gap > 0 ? clampBpm(60000 / gap, r) : null;
}

/** The tempos the practice setup allows: the widest range any level offers, dotted-beat ranges included. */
export function metronomeRange(cfg: Configs): TempoRange {
  const all = [...cfg.levels.levels.map((l) => l.tempo), cfg.levels.compound.dottedBpm];
  return { min: Math.min(...all.map((t) => t.minBpm)), max: Math.max(...all.map((t) => t.maxBpm)) };
}
