/**
 * What the scan and performance screens need from the composition root (01 section 4.2). The screens read the
 * session's view store and call the session's gesture methods; they never drive audio themselves (04 section 3.3).
 * The per-note follower events reach the overlay straight from `session.events`, never through React state.
 */
import { createContext, useContext } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import type { AppSettings, AttemptRecord, AudioRouteInfo, Configs, Emitter, PreparedExcerpt, SessionEvent, SessionState } from '../../../core/types.ts';
import type { SessionView, SoundView, TryOptions } from '../../../session/index.ts';
import type { FrameNotation } from '../../../ui/score-frame/index.ts';
import type { Readable } from '../home/services.ts';
import type { CalStatus } from '../../compose/calibration-status.ts';
import type { DiagnosticsServices } from '../states/services.ts';

/** The part of `PracticeSession` the screens call. A structural subset, so the real session fits and tests can fake it. */
export interface PracticeSessionPort {
  readonly events: Emitter<SessionEvent>;
  readonly state: SessionState;
  readonly prepared: PreparedExcerpt | null;
  /** Ranking facts of the excerpt on screen (scan chip, cover notice). */
  readonly pending: { mode: 'ranked' | 'practice'; seenBefore: boolean; skipLimitHit: boolean; revealed: boolean; scanSec: number; listenedFirst?: boolean } | null;
  /** Call synchronously from the first gesture (Start scan). */
  ensureAudio(): Promise<AudioRouteInfo>;
  revealScan(): void;
  startTake(): Promise<void>;
  stop(): Promise<AttemptRecord | null>;
  skip(): Promise<void>;
  /** Cents; winds, brass, strings. */
  captureTuningNote(): Promise<number>;
  playVoiceReference(): Promise<void>;
  /** Try again after an error: runs the failed step again (prepare, or back to the read-through). False: nothing to retry. */
  retry?(): boolean;
  /** 04 section 4.4: a rotation during the count-in cancels and restarts it. Not on `PracticeSession` yet. */
  restartCountIn?(reason: 'rotation'): void;
  /** The running try's clock (bar 1 beat 1 on the audio clock, tempo, count-in beats); null outside a try. */
  readonly takeClock?: { t0: number; bpm: number; countInBeats: number } | null;
}

export interface PracticeFlowServices {
  configs: Configs;
  session: PracticeSessionPort;
  /** The session's store (`createSessionStore(session.events)`), read by both screens. */
  view: StoreApi<SessionView>;
  /** `() => import('../notation/index.ts').then(bindNotation)`: keeps notation a lazy chunk (PLAN ruling 39). */
  loadNotation: () => Promise<FrameNotation>;
  settings: Readable<AppSettings>;
  /** Switches the cover's ranked take to practice for the same settings ("Practice instead", 04 section 5.3). */
  practiceInstead(): void | Promise<void>;
  /** True when a skip now would exceed the post-reveal limit, so the next excerpt is practice (04 section 5.10). */
  skipLimitReached?(): boolean;
  /** One bar of clicks at the take tempo ("Hear the tempo"). Absent: the button is not shown. */
  hearTempo?(): Promise<void>;
  /**
   * "Listen first" (05 §4.3, §9.4): in practice it plays at once; in ranked (after the screen's confirm) the take
   * becomes practice now, `view.mode` turns 'practice', the countdown runs on without auto start, and the attempt
   * records `listened-first`. Call from the click (it unlocks audio).
   */
  listenFirst?(): Promise<void>;
  /** "Hear the key" (instruments, 05 §10): the concert home chord, root at or below the first note. Never changes the take. */
  hearKey?(): Promise<void>;
  /** "Hear starting pitch" (voice): the key chord, then the first note. Same as `session.playVoiceReference`. */
  hearStartingPitch?(): Promise<void>;
  /** Stops any sound at once ("Stop", leaving the screen). Never touches a take. */
  stopSounds?(): void;
  /** What is sounding now: the playing button, the live caption and the bar highlight (05 §8.8). */
  sounds?: StoreApi<SoundView>;
  /** iOS only: true once the wake lock request failed, which shows the Auto-Lock hint. */
  wakeLockFailed?: Readable<boolean>;
  /** The shared calibration status (round 2, 01-ux §4): the read-through's line and the Calibrate action. */
  calibrationStatus?: Readable<CalStatus>;
  /** "Save diagnostics" on the sound-didn't-start and microphone-didn't-open screens. */
  diagnostics?: DiagnosticsServices;
  /** Input meter gate, dBFS (the no-signal gate). */
  inputGateDb?: number;
  reducedMotion?: () => boolean;
  highContrast?: () => boolean;
  /**
   * The audio clock of what the player hears now (`AudioBackend.audibleNow`): the scheduled time of the click coming
   * out of the speakers at this moment. Drives the try's beat line, count-in track and beat dots. Absent: they follow
   * the session's events instead and the beat line is not drawn.
   */
  audibleNow?: () => number;
  /** Turns the beat line on or off from the try screen; remembered in `display.beatLine`. */
  setBeatLine?: (on: boolean) => void;
  /**
   * The other switches of the try screen: the click through the music (`metronome`), the accent on beat one, listening.
   * Remembered in the practice settings; a change made during a try applies from the next one.
   */
  setTryOption?: (o: TryOptions) => void;
}

const Services = createContext<PracticeFlowServices | null>(null);

export const PracticeFlowServicesProvider = Services.Provider;

export function usePracticeFlowServices(): PracticeFlowServices {
  const s = useContext(Services);
  if (!s) throw new Error('The practice screens need PracticeFlowServicesProvider');
  return s;
}
