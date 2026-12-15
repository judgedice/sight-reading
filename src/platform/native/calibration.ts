/**
 * Native calibration service (docs/native/AUDIO-DESIGN.md section 5, "When calibration can be skipped or shortened";
 * PLAN R86). The `Calibration` record is still made only by `src/calibration/run.ts`; this adds, on the native path only:
 *
 * - the latency record in kv under `native:latency:<routeKey>` (`{ predictedMs, measuredMs, trust, at, profile }`);
 * - the stale guard (rule 2): on every `unlock` and route event, a stored measured calibration whose route now reports a
 *   `predictedMs` more than 2 ms from the one stored with it is marked stale, through the app's own mechanism
 *   (`Calibration.stale` in the calibrations repo, which `isMeasuredFor` and `rankedAvailability` already read);
 *
 * PLAN R95: a run is one measuring burst, so the engine's loopback pre-check (rule 3) and cross-check (rule 5) no longer
 * play. Records written before R95 still read: `profile` may be one of the older values and `crossCheckMs` may be set.
 *
 * Reported latency never ranks: nothing here writes a calibration, changes a gate or reads `predictedMs` for anything
 * but the staleness test.
 */
import type { AudioBackend, KeyValue, StoreRepos } from '../../core/platform.ts';
import type { AudioRouteInfo, Calibration, JsonValue } from '../../core/types.ts';
import type { LatencyReport } from './audio/ipc.ts';

/** Where the latency record of a route is kept (kv). */
export const KV_NATIVE_LATENCY_PREFIX = 'native:latency:';
export const nativeLatencyKey = (routeKey: string): string => `${KV_NATIVE_LATENCY_PREFIX}${routeKey}`;

/** `single-burst`: every run since PLAN R95. The other two are in records written before it. */
export type NativeCalProfile = 'single-burst' | 'native-short' | 'standard';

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
  /** Records written before PLAN R95 only: the engine's own loopback measurement minus `measuredMs` when they differed by more than 1.5 ms. */
  crossCheckMs?: number;
  /** Only while the stale guard itself marked this record's calibration stale: the guard lifts the mark when the report returns. */
  guardStale?: boolean;
}

/** A reported latency that moves more than this marks the stored calibration stale, ms (PLAN R86). */
export const STALE_PREDICTED_MS = 2;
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

/** The members of `NativeAudioBackend` this module uses. */
export interface NativeLatencySource {
  latencyReport(): LatencyReport | null;
  onLatency?(cb: (r: AudioRouteInfo) => void): () => void;
  onRouteChange?(cb: (r: AudioRouteInfo) => void): () => void;
}

export interface NativeCalibrationDeps {
  audio: NativeLatencySource;
  kv: KeyValue;
  repos: Pick<StoreRepos, 'calibrations'>;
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
  constructor(private readonly d: NativeCalibrationDeps) {}

  /** The record for an accepted calibration, from the engine's latency report at that moment. Plays nothing. */
  describe(c: Calibration): PendingLatency {
    const report = this.d.audio.latencyReport();
    const record: NativeLatencyRecord = { predictedMs: predictedMsOf(report), measuredMs: c.roundTripMs, trust: report?.trust ?? 'C', at: c.measuredAt, profile: 'single-burst' };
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
