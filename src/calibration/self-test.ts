/**
 * Audio self-test (01 §7.9, 04 §5.9 item 7): the automated substitute for a device checklist. Reads the measuring
 * burst, the clock-rate check, the applied-constraints readback and the frame rate during a 2 s overlay stress, and
 * returns a pass/fail list plus a diagnostics export. It plays nothing of its own when handed the calibration's burst
 * (PLAN R95: the test tone and the one-bar count-in it used to play are gone; every try's own count-in recheck is the
 * safety net). The export holds
 * numbers, flags and labels only: never audio, templates or device labels (R9, 05 §5.2).
 */
import type { PlatformCapabilities } from '../core/platform.ts';
import type { AudioRouteInfo, Calibration, ClickTimbre, JsonValue } from '../core/types.ts';
import { runClockRateCheck, type ClockRateResult } from './clock-rate.ts';
import { runLoopbackCalibration, type CalibrationDeps, type CalibrationProgress, type LoopbackRun } from './run.ts';

export type SelfTestItemId = 'clicks' | 'clock-rate' | 'processing' | 'frame-rate';
export type SelfTestStatus = 'pass' | 'fail' | 'skipped';

export interface SelfTestItem {
  id: SelfTestItemId;
  status: SelfTestStatus;
  /** Numbers, flags and short labels only (JSON). */
  detail: Record<string, number | string | boolean | null>;
}

/** Frame-rate probe: the app renders an overlay stress for `durSec` and reports requestAnimationFrame timing. */
export type FrameRateProbe = (durSec: number) => Promise<{ fps: number; p95FrameMs: number }>;

/** Overlay stress length, seconds (01 §7.9). */
export const FRAME_STRESS_SEC = 2;
/**
 * Frame-rate pass mark: p95 frame interval at most two 60 Hz frames. 01 names the check without a threshold; this
 * is P14's reading (one dropped frame in a row is tolerated, a stalling overlay is not).
 */
export const FRAME_P95_MAX_MS = 2 * (1000 / 60) + 0.5;

export interface SelfTestOptions {
  route: AudioRouteInfo;
  capabilities: PlatformCapabilities;
  timbre: ClickTimbre;
  /** Context recreate for the clock-rate check (05 W3). */
  recreate?: () => Promise<void>;
  frameProbe?: FrameRateProbe;
  /** For the export header. */
  appBuild?: string;
  /**
   * The loopback run calibration has just made on this route: reused instead of playing the burst a second time (one
   * flow, 04 §5.9). Omitted: the self-test runs its own.
   */
  loopback?: LoopbackRun;
  /** A clock-rate result measured moments ago on this context: reused instead of measuring again. */
  clock?: ClockRateResult;
  /** Stage and per-sound timing for the screen (presentation only). */
  progress?: CalibrationProgress;
}

export interface SelfTestResult {
  passed: boolean;
  items: SelfTestItem[];
  /** The loopback calibration measured by the self-test, if accepted (the caller may store it). */
  calibration: Calibration | null;
  /** JSON-safe diagnostics (`exportDiagnostics` serialises it). */
  diagnostics: SelfTestDiagnostics;
}

export interface SelfTestDiagnostics {
  kind: 'audio-self-test';
  version: 1;
  at: string;
  appBuild: string | null;
  platform: PlatformCapabilities['platform'];
  osFamily: PlatformCapabilities['osFamily'];
  displayMode: PlatformCapabilities['displayMode'];
  outputLatencyReported: boolean;
  /**
   * `trackSampleRate`: the microphone track's own rate (the hands-free signature is 8 or 16 kHz); null when the
   * browser does not report it. Numbers and the coarse input kind only: no label, no device id.
   */
  route: Pick<AudioRouteInfo, 'inputKind' | 'outputMode' | 'sampleRate' | 'appliedProcessing'> & { reportedLatencyMs: number | null; trackSampleRate: number | null };
  audio: { contextSampleRate: number; contextRecreated: boolean; audioSessionType: string | null; clockRateError: number | null; captureRelay: boolean };
  items: SelfTestItem[];
}

const round = (x: number | null | undefined, dp = 2): number | null => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** dp) / 10 ** dp);

export async function runSelfTest(deps: CalibrationDeps, o: SelfTestOptions): Promise<SelfTestResult> {
  const { audio, budget } = deps;
  const items: SelfTestItem[] = [];
  const speakers = o.route.outputMode === 'speakers';

  // Clock rate (any output mode).
  const clock: ClockRateResult = o.clock ?? (await runClockRateCheck(audio, budget, o.recreate ? { recreate: o.recreate } : {}));
  items.push({
    id: 'clock-rate',
    // A clock that could not be measured fails nothing (clock-rate.ts), so it reads as not run, with its reason.
    status: clock.state === 'unmeasured' ? 'skipped' : clock.ok ? 'pass' : 'fail',
    detail: {
      errorPct: clock.error === null ? null : round(clock.error * 100, 3),
      recreated: clock.recreated,
      state: clock.state,
      ...(clock.state === 'unmeasured' ? { reason: 'unmeasured' } : {}),
    },
  });

  // The measuring burst (speakers).
  let run: LoopbackRun | null = null;
  if (speakers) {
    run = o.loopback ?? (await runLoopbackCalibration(deps, { route: o.route, timbre: o.timbre, clockRateError: clock.error, ...(o.progress ? { progress: o.progress } : {}) }));
    const lb = run.loopback;
    items.push({
      id: 'clicks',
      status: lb.accepted ? 'pass' : 'fail',
      detail: {
        found: lb.clicksFound,
        of: lb.clicksScheduled,
        rtlMs: round(lb.rtlMs),
        madMs: round(lb.madMs),
        failure: lb.failure,
        noiseFloorDb: round(lb.noiseFloorDb, 1),
        aecSuspected: run.aec.suspected,
        aecFadeDb: round(run.aec.fadeDb, 1),
      },
    });
  } else {
    items.push({ id: 'clicks', status: 'skipped', detail: { reason: 'headphones' } });
  }

  // Applied constraints readback (05 W5, gate (d)): none of the three may read true.
  const ap = o.route.appliedProcessing;
  const on = [ap.echoCancellation, ap.noiseSuppression, ap.autoGainControl].some((v) => v === true);
  items.push({
    id: 'processing',
    status: on ? 'fail' : 'pass',
    detail: { echoCancellation: ap.echoCancellation, noiseSuppression: ap.noiseSuppression, autoGainControl: ap.autoGainControl },
  });

  // Frame rate during the overlay stress.
  if (o.frameProbe) {
    const f = await o.frameProbe(FRAME_STRESS_SEC);
    items.push({
      id: 'frame-rate',
      status: f.p95FrameMs <= FRAME_P95_MAX_MS ? 'pass' : 'fail',
      detail: { fps: round(f.fps, 1), p95FrameMs: round(f.p95FrameMs, 1), maxP95Ms: round(FRAME_P95_MAX_MS, 1) },
    });
  } else {
    items.push({ id: 'frame-rate', status: 'skipped', detail: { reason: 'no-probe' } });
  }

  const order: SelfTestItemId[] = ['clicks', 'clock-rate', 'processing', 'frame-rate'];
  items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const info = audio.audioInfo();
  const diagnostics: SelfTestDiagnostics = {
    kind: 'audio-self-test',
    version: 1,
    at: deps.clockWall(),
    appBuild: o.appBuild ?? null,
    platform: o.capabilities.platform,
    osFamily: o.capabilities.osFamily,
    displayMode: o.capabilities.displayMode,
    outputLatencyReported: o.capabilities.outputLatencyReported,
    route: {
      inputKind: o.route.inputKind,
      outputMode: o.route.outputMode,
      sampleRate: o.route.sampleRate,
      appliedProcessing: { ...o.route.appliedProcessing },
      reportedLatencyMs: o.route.reportedLatencySec === undefined ? null : round(o.route.reportedLatencySec * 1000),
      trackSampleRate: o.route.trackSampleRate ?? null,
    },
    audio: {
      contextSampleRate: info.contextSampleRate,
      contextRecreated: info.contextRecreated,
      audioSessionType: info.audioSessionType,
      clockRateError: round(info.clockRateError ?? clock.error, 5),
      captureRelay: audio.captureRelay,
    },
    items: items.map((i) => ({ ...i, detail: { ...i.detail } })),
  };
  return { passed: items.every((i) => i.status !== 'fail'), items, calibration: run?.calibration ?? null, diagnostics };
}

/** Serialises the diagnostics export (Settings > Audio > [Export diagnostics]). */
export function exportDiagnostics(d: SelfTestDiagnostics): string {
  return JSON.stringify(d as unknown as JsonValue, null, 2);
}
