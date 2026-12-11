/**
 * Native calibration service (docs/native/AUDIO-DESIGN.md section 5, "When calibration can be skipped or shortened";
 * PLAN R86). The `Calibration` record is still made only by `src/calibration/run.ts`; this adds, on the native path only:
 *
 * - the latency record in kv under `native:latency:<routeKey>` (`{ predictedMs, measuredMs, trust, at, profile }`);
 * - the stale guard (rule 2): on every `unlock` and route event, a stored measured calibration whose route now reports a
 *   `predictedMs` more than 2 ms from the one stored with it is marked stale, through the app's own mechanism
 *   (`Calibration.stale` in the calibrations repo, which `isMeasuredFor` and `rankedAvailability` already read);
 * - the profile of a speaker run (rule 3): the engine's `measureLoopback()` first, and the shorter click gaps when it passes;
 * - the cross-check (rule 5): the engine's measurement against the stored round trip, kept in the record when they differ.
 *
 * Reported latency never ranks: nothing here writes a calibration, changes a gate or reads `predictedMs` for anything
 * but the staleness test.
 */
import type { AudioBackend, KeyValue, StoreRepos } from '../../core/platform.ts';
import type { AudioRouteInfo, Calibration, JsonValue } from '../../core/types.ts';
import type { LatencyReport, LoopbackEstimate } from './audio/ipc.ts';

/** Where the latency record of a route is kept (kv). */
export const KV_NATIVE_LATENCY_PREFIX = 'native:latency:';
export const nativeLatencyKey = (routeKey: string): string => `${KV_NATIVE_LATENCY_PREFIX}${routeKey}`;

export type NativeCalProfile = 'native-short' | 'standard';

/**
 * The two phases of the native service that make sound: `quick` is the pre-check (rule 3) before the run and `confirm`
 * the cross-check (rule 5) after it. Each plays `NATIVE_LOOPBACK_CLICKS` clicks through the engine's own loopback.
 */
export type NativeCalPhase = 'quick' | 'confirm';
/** Clicks the engine's loopback plays (`NativeAudioBackend.measureLoopback`). */
export const NATIVE_LOOPBACK_CLICKS = 8;

/**
 * What the screen shows while a native phase plays (presentation only; nothing here changes what is played or measured).
 * `onPhase` is called before the phase's first click is scheduled. The engine schedules and reports its clicks as a
 * whole, so there is no per-click time: the screen highlights the step for as long as the phase lasts.
 */
export interface NativePhaseProgress {
  onPhase?(phase: NativeCalPhase): void;
}

/** What `native:latency:<routeKey>` holds (JSON). */
export interface NativeLatencyRecord {
  /** The engine's reported round trip (output plus input), ms; null when it could not say (trust C, or a missing part). */
  predictedMs: number | null;
  /** The calibration's own round trip, ms. */
  measuredMs: number;
  trust: 'A' | 'B' | 'C';
  /** ISO 8601 UTC: `Calibration.measuredAt`. */
  at: string;
  /** Which click schedule the run used. */
  profile: NativeCalProfile;
  /** Only when the engine's own loopback measurement differed from `measuredMs` by more than `CROSS_CHECK_MS`: engine minus calibration, ms. */
  crossCheckMs?: number;
  /** Only while the stale guard itself marked this record's calibration stale: the guard lifts the mark when the report returns. */
  guardStale?: boolean;
}

/** A reported latency that moves more than this marks the stored calibration stale, ms (PLAN R86). */
export const STALE_PREDICTED_MS = 2;
/** The engine's loopback and the stored round trip may differ by this much before it is noted, ms. */
export const CROSS_CHECK_MS = 1.5;
/** The pre-check passes on at least this many found clicks, at most this MAD and under this round trip, ms. */
export const PRECHECK = { minFound: 7, maxMadMs: 0.5, maxRoundTripMs: 100 } as const;
/** Click gaps of the short profile, seconds (the standard run's are 0.4 to 0.7). */
export const NATIVE_SHORT_GAP_SEC: [number, number] = [0.2, 0.35];

/** `(outputSec + inputSec) * 1000`; null when either side is unknown. */
export function predictedMsOf(l: Pick<LatencyReport, 'outputSec' | 'inputSec'> | null | undefined): number | null {
  if (!l || l.outputSec === null || l.inputSec === null) return null;
  const ms = (l.outputSec + l.inputSec) * 1000;
  return Number.isFinite(ms) ? ms : null;
}

/** Rule 2: the reported latency moved by more than 2 ms. Either side null never counts. */
export function predictedMoved(stored: number | null, now: number | null): boolean {
  return stored !== null && now !== null && Math.abs(now - stored) > STALE_PREDICTED_MS;
}

/** Rule 3's pre-check, from the engine's loopback estimate. */
export function precheckPasses(e: Pick<LoopbackEstimate, 'found' | 'roundTripMs' | 'madMs'>): boolean {
  return e.roundTripMs !== null && e.madMs !== null && e.found >= PRECHECK.minFound && e.madMs <= PRECHECK.maxMadMs && e.roundTripMs < PRECHECK.maxRoundTripMs;
}

/** The members of `NativeAudioBackend` this module uses. */
export interface NativeLatencySource {
  latencyReport(): LatencyReport | null;
  measureLoopback(): Promise<LoopbackEstimate>;
  onLatency?(cb: (r: AudioRouteInfo) => void): () => void;
  onRouteChange?(cb: (r: AudioRouteInfo) => void): () => void;
}

export interface NativeCalibrationDeps {
  audio: NativeLatencySource;
  kv: KeyValue;
  repos: Pick<StoreRepos, 'calibrations'>;
}

export interface ChosenProfile {
  profile: NativeCalProfile;
  /** Click gaps for `runLoopbackCalibration`; absent for the standard run. */
  gapSec?: [number, number];
}

/** What a run leaves for `save` to write once the calibration is stored. */
export interface PendingLatency {
  routeKey: string;
  measuredAt: string;
  record: NativeLatencyRecord;
}

/**
 * The native calibration hooks the composition root hands to `createCalibrationServices` and `composeApp`. Built by
 * `bootNative`; absent on the web.
 */
export class NativeCalibration {
  /**
   * End-to-end test hook (`window.__sr.native`, exposed only with `SR_E2E_HOOKS=1`): treats the pre-check as failed, so
   * the standard profile runs on a device whose pre-check would pass.
   */
  precheckDisabled = false;

  constructor(private readonly d: NativeCalibrationDeps) {}

  /**
   * Every phase that made sound since the page loaded, in order (`window.__sr.native.phases`, for the end-to-end harness:
   * each must have shown as a highlighted step on screen).
   */
  readonly phases: NativeCalPhase[] = [];

  private enter(phase: NativeCalPhase, p: NativePhaseProgress | undefined): void {
    this.phases.push(phase);
    p?.onPhase?.(phase);
  }

  /** Rule 3: on speakers, the engine's loopback first; the short profile only when it passes. Never throws. */
  async chooseProfile(progress?: NativePhaseProgress): Promise<ChosenProfile> {
    if (this.precheckDisabled) return { profile: 'standard' };
    try {
      this.enter('quick', progress);
      return precheckPasses(await this.d.audio.measureLoopback()) ? { profile: 'native-short', gapSec: NATIVE_SHORT_GAP_SEC } : { profile: 'standard' };
    } catch {
      return { profile: 'standard' };
    }
  }

  /**
   * The record for an accepted calibration. Loopback runs are cross-checked against the engine's own measurement
   * (the calibration stays whatever it says); a failing cross-check measurement is ignored. Never throws.
   */
  async describe(c: Calibration, profile: NativeCalProfile, progress?: NativePhaseProgress): Promise<PendingLatency> {
    const report = this.d.audio.latencyReport();
    const record: NativeLatencyRecord = { predictedMs: predictedMsOf(report), measuredMs: c.roundTripMs, trust: report?.trust ?? 'C', at: c.measuredAt, profile };
    if (c.method === 'loopback') {
      try {
        this.enter('confirm', progress);
        const e = await this.d.audio.measureLoopback();
        if (e.roundTripMs !== null && Math.abs(e.roundTripMs - c.roundTripMs) > CROSS_CHECK_MS) record.crossCheckMs = e.roundTripMs - c.roundTripMs;
      } catch {
        /* the cross-check is advice; the calibration stands */
      }
    }
    return { routeKey: c.routeKey, measuredAt: c.measuredAt, record };
  }

  /** Writes the latency record. Never throws: a store that fails must not undo a stored calibration. */
  async write(p: PendingLatency): Promise<void> {
    try {
      await this.d.kv.set(nativeLatencyKey(p.routeKey), p.record as unknown as JsonValue);
    } catch {
      /* the next run writes it again */
    }
  }

  /**
   * Rule 2: marks the route's stored calibration stale when the reported `predictedMs` moved more than 2 ms from the one
   * stored with it. Does nothing without a stored measured calibration, a stored non-null `predictedMs`, or a current
   * non-null one (trust C).
   *
   * The record must be the one written for the stored calibration (`at` is its `measuredAt`). A record left by an earlier
   * calibration of the same route describes another measurement: comparing against it marked a calibration made minutes
   * ago stale (the report had moved since the older run, or the guard ran between the calibration and its record being
   * stored). The mark is also not a latch: when the report is back within 2 ms of the stored one, a mark this guard
   * made is lifted, so a report that moved only while a stream was reopening costs nothing.
   *
   * Returns whether it changed the calibration. Never throws.
   */
  async guard(routeKey: string): Promise<boolean> {
    try {
      const rec = (await this.d.kv.get(nativeLatencyKey(routeKey))) as unknown as NativeLatencyRecord | undefined;
      if (!rec) return false;
      const c = await this.d.repos.calibrations.get(routeKey);
      if (!c || c.routeKey !== routeKey || (c.method !== 'loopback' && c.method !== 'play-along') || rec.at !== c.measuredAt) return false;
      const now = predictedMsOf(this.d.audio.latencyReport());
      if (predictedMoved(rec.predictedMs ?? null, now)) {
        if (c.stale) return false;
        await this.d.repos.calibrations.put({ ...c, stale: true });
        await this.d.kv.set(nativeLatencyKey(routeKey), { ...rec, guardStale: true } as unknown as JsonValue);
        return true;
      }
      if (c.stale && rec.guardStale === true && now !== null && (rec.predictedMs ?? null) !== null) {
        await this.d.repos.calibrations.put({ ...c, stale: false });
        const { guardStale: _lifted, ...rest } = rec;
        await this.d.kv.set(nativeLatencyKey(routeKey), rest as unknown as JsonValue);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * The backend as before, except that every `unlock()` result and every engine route event first runs the stale guard.
   * `unlock()` itself is still called synchronously (05 W1); only its promise waits for the guard. `onStale` runs after a
   * calibration was marked.
   */
  guarded<A extends AudioBackend>(audio: A, onStale: () => void): A {
    const run = async (r: AudioRouteInfo): Promise<void> => {
      if (await this.guard(r.routeKey)) onStale();
    };
    this.d.audio.onLatency?.((r) => void run(r));
    this.d.audio.onRouteChange?.((r) => void run(r));
    const unlock: AudioBackend['unlock'] = () => audio.unlock().then(async (r) => (await run(r), r));
    return new Proxy(audio, {
      get(target, prop) {
        if (prop === 'unlock') return unlock;
        const v: unknown = Reflect.get(target, prop, target);
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
  }
}
