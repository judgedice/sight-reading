/**
 * What the calibration card needs from the rest of the app (01 section 4.2). `app` may not import `calibration`, so
 * the composition root adapts `runLoopbackCalibration`, `runPlayAlongCalibration`, `runSelfTest` and
 * `calibrationPlan` to these shapes: each is a structural subset of the matching type in `src/calibration`.
 *
 * One flow (owner feedback on a real Mac; PLAN R95): a run is one measuring burst and the audio check together, with
 * one line, one bar and one result. The check reads the burst; it plays nothing.
 */
import { createContext, useContext } from 'react';
import type { PlatformCapabilities } from '../../../core/platform.ts';
import type { AudioRouteInfo, Calibration, OutputMode } from '../../../core/types.ts';
import type { InputPicker } from '../../input-picker.tsx';

/** `CalibrationPlan`: what a run on an output will play, from config. */
export interface CalPlan {
  /** Sounds the player hears: the clicks of the burst, or the play-along clicks. */
  sounds: number;
  /** About how long the whole run takes, seconds. */
  seconds: number;
}

/** Live progress, timed from the audio clock: `onSound` when sound `index` of the run is audible (scheduled time plus output latency). */
export interface CalProgress {
  onSound(index: number): void;
}

export interface LoopbackOutcome {
  accepted: boolean;
  /** `LoopbackFailure` or null. */
  failure: string | null;
  rtlMs: number | null;
  madMs: number | null;
  clicksFound: number;
  clicksScheduled: number;
  /** `LoopbackRun.aec.suspected`. */
  aecSuspected: boolean;
  /** The record to store, or null when loopback failed. */
  calibration: Calibration | null;
  /** The audio check made straight after from the same burst (it plays nothing); null when it could not run. */
  checks: SelfTestOutcome | null;
}

export interface PlayAlongOutcome {
  accepted: boolean;
  failure: string | null;
  rtlMs: number | null;
  madMs: number | null;
  notesFound: number;
  clicks: number;
  /** Per click: onset minus click, ms; null when no note matched. */
  offsetsMs: (number | null)[];
  calibration: Calibration | null;
  /** The audio check run straight after (silent on headphones); null when it could not run. */
  checks: SelfTestOutcome | null;
}

export type SelfTestItemId = 'clicks' | 'clock-rate' | 'processing' | 'frame-rate';

export interface SelfTestOutcome {
  passed: boolean;
  /** `reason`: why an item was skipped (`headphones`, `no-probe`), else null. */
  items: { id: SelfTestItemId; status: 'pass' | 'fail' | 'skipped'; reason: string | null }[];
  /** JSON text of the diagnostics export: numbers and flags only, no audio (01 section 7.9). */
  diagnosticsJson: string;
}

export interface AudioPrefs {
  outputMode: OutputMode;
}

export interface CalibrationServices {
  capabilities: PlatformCapabilities;
  /** Round-trip latency above which takes are unranked and the card shows the neutral delay warning (`grading.ranked.maxRtlMs`). Never read as Bluetooth. */
  maxRtlMs: number;
  /** What a run on this output plays (counts from `measurement-budget.json`) and about how long. */
  plan(outputMode: OutputMode): CalPlan;
  prefs(): AudioPrefs;
  setPrefs(p: Partial<AudioPrefs>): Promise<void>;
  /**
   * The microphone picker: a select when two or more microphones are listed, the name when there is one, the fallback
   * text before the platform can say. Absent: the card shows the fallback text only.
   */
  inputs?: InputPicker;
  /** Call synchronously from the Start click (01 section 7.1, 05 W1). Resolves with the route after the permission prompt. */
  unlock(): Promise<AudioRouteInfo>;
  /**
   * Speakers: one measuring burst. When its own clicks do not agree it plays once more, after `onBurst(2)` (the bar
   * restarts); the outcome is the last burst's.
   */
  runLoopback(o: CalProgress & { onBurst(attempt: number): void }): Promise<LoopbackOutcome>;
  /** Headphones (or after loopback failed): play-along clicks, then the audio check's silent items. */
  runPlayAlong(o: CalProgress & { onNote(index: number, offsetMs: number | null): void }): Promise<PlayAlongOutcome>;
  save(c: Calibration): Promise<void>;
  /** Offers the diagnostics text as a download. */
  exportDiagnostics(json: string): void;
}

const Ctx = createContext<CalibrationServices | null>(null);
export const CalibrationServicesProvider = Ctx.Provider;

/** The services for the calibrate route; null until the composition root provides them. */
export function useCalibrationServices(): CalibrationServices | null {
  return useContext(Ctx);
}
