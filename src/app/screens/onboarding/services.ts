/**
 * What onboarding needs from the app. The composition root builds this from the store, the platform and the
 * calibration package (`app` may not import `calibration` or `platform/web`).
 */
import { createContext, useContext } from 'react';
import type { PlatformCapabilities } from '../../../core/platform.ts';
import type { Configs, Instrument } from '../../../core/types.ts';
import type { CalibrationServices } from '../calibration/services.ts';
import type { OutputPicker } from '../../output-picker.tsx';
import type { MicBrowser, MicProblem } from '../states/mic.ts';
import type { CalibrationResult } from '../calibration/CalibrationCard.tsx';
import type { MatchNoteService } from '../../../session/index.ts';
import type { HearState, OnboardingProgress } from './flow.ts';

export type MicOutcome = { ok: true } | { ok: false; problem: MicProblem };

export interface OnboardingResult {
  displayName: string;
  instrumentId: string;
  showBeta: boolean;
  /** true when the microphone was allowed; false shows the "Microphone off" banner on Home. */
  micAllowed: boolean;
  /** null when the stage was never reached (microphone declined). */
  calibration: CalibrationResult | null;
  /** Hear you: heard, skipped, or not reached (round 3, R74). */
  hear: Exclude<HearState, 'pending'>;
  /** Ready's main button opens the first try (a difficulty 1 scale, or a piece for an instrument without scales); "Go to Home" opens Home. */
  start: 'first-piece' | 'home';
}

export interface OnboardingServices {
  capabilities: PlatformCapabilities;
  /** `configs.instruments.instruments`. */
  instruments: readonly Instrument[];
  /** null: nothing is preselected (a first run). */
  initial: { instrumentId: string | null; showBeta: boolean };
  /** A saved position to resume (`AppSettings.onboardingProgress`, read by `restoreProgress`); null starts at Welcome. */
  progress?: unknown;
  /** Saves the position on every step change; null clears it. */
  saveProgress?(p: OnboardingProgress | null): void;
  /** Placement length (`progression.placement.excerpts`) and the minutes copy says it takes. */
  placement: { excerpts: number; minutes: number };
  levelCount: number;
  /**
   * True when difficulty 1 is scales for the instrument (PLAN R91: it has a scale set). Ready then says "1 Simple
   * scales" and its button reads "Start my first scale". Omitted: pieces.
   */
  startsWithScale?(instrumentId: string): boolean;
  /** Eligible excerpts at a level (corpus `countEligible`, as Home): the difficulty step marks empty and thin levels. */
  countEligible?(instrumentId: string, level: number, meter: string | null): number;
  /** The `levels.json` description of a level. */
  levelDescription(level: number): string;
  /** Which unblock steps the denied card shows. */
  micBrowser: MicBrowser;
  /** Runs unlock and `getUserMedia`. Call synchronously from the click (01 section 7.1). */
  requestMic(): Promise<MicOutcome>;
  calibration: CalibrationServices;
  /** The output device picker (native only; a browser cannot name its output). Omitted: the Microphone step keeps the kind choice alone. */
  outputs?: OutputPicker;
  /** Saves profile and settings (onboardingDone, difficulty 1) and returns where to go: the first try (a scale's read-through or a piece's cover), or Home. */
  finish(r: OnboardingResult): Promise<string>;
  /** A range-picture note button in the picker: that sounding MIDI note for 1 s. Call from the click. */
  playNote?(concertMidi: number): Promise<void>;
  /**
   * The engine for the "Hear you" stage (round 3, R74): any note, no target. It runs on the instrument chosen in
   * onboarding, so the stored instrument is not part of it. Omitted: the stage is left out.
   */
  match?: {
    service: Pick<MatchNoteService, 'listenAny' | 'stop' | 'nowMs'>;
    cfg: Configs;
    /** True when the microphone is already allowed. */
    micAllowed(): Promise<boolean>;
    /** Runs the permission request. Call synchronously from the click. */
    requestMic(): Promise<MicOutcome>;
  };
  /**
   * "Play my range" on the picked card (round 2, 01-ux section 2): the same session sound as Practice. Omitted: the
   * picture alone.
   */
  pickerSound?: {
    /** Call from the click. Plays the concert MIDI notes in order in the instrument's sound. */
    play(instrumentId: string, midis: readonly number[]): Promise<void>;
    stop(): void;
    /** Starts loading the instrument's samples (hover or focus). Never plays. */
    prepare(instrumentId: string): void;
    state: { get(): { playing: string | null; index: number | null; failed: boolean }; subscribe(l: () => void): () => void };
  };
  /** Opens "Match a note" inside onboarding. Omitted: the row is not shown. */
  openMatch?(): void;
  /** Stops any sound at once (leaving the step). */
  stopSounds?(): void;
}

const Ctx = createContext<OnboardingServices | null>(null);
export const OnboardingServicesProvider = Ctx.Provider;

export function useOnboardingServices(): OnboardingServices | null {
  return useContext(Ctx);
}
