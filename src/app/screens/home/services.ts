/**
 * What Home needs from the composition root. The app layer may not import corpus/ or platform/, so the counts, the
 * stores and the banner facts arrive here (01 section 4.2). Every `Readable` is a store snapshot: `get` returns a
 * stable value until something changes.
 */
import type { StoreApi } from 'zustand/vanilla';
import type { AppSettings, Configs, LetterGrade, PlayerProfile, PracticeSettings, ScalesConfig } from '../../../core/types.ts';
import type { CalStatus } from '../../compose/calibration-status.ts';
import type { RankedAvailability, SessionView, SoundView } from '../../../session/index.ts';
import type { MicBrowser } from '../states/mic.ts';

export interface Readable<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}

export interface Writable<T> extends Readable<T> {
  /** Replaces the value and persists it. */
  set(next: T): void;
}

/** Today's totals (04 section 5.2 Today strip). `takes` counts every attempt; `ranked` the ranked ones. */
export interface TodayStats {
  takes: number;
  ranked: number;
  xp: number;
  /** Tries started today that reached bar 1, graded or not (`compose/tries.ts`). Absent: read `takes`. */
  tries?: number;
}

/** The newest try that reached bar 1 ("Last try: B 78, Title · All tries"). `grade` and `score` are null when not graded. */
export interface LastTry {
  id: string;
  excerptId: string;
  title: string;
  grade: LetterGrade | null;
  score: number | null;
}

export type PickerSoundState = { playing: string | null; index: number | null; failed: boolean };

/** "Play my range" in the picker (round 2, 01-ux §2): notes in order in the instrument's sound. */
export interface PickerSound {
  /** Call from the click. Plays the concert MIDI notes in order; a second call replaces the first. */
  play(instrumentId: string, midis: readonly number[]): Promise<void>;
  stop(): void;
  /** Start loading the instrument's samples (hover or focus). Never plays. */
  prepare(instrumentId: string): void;
  /** `playing` names the instrument whose range sounds, `index` the note in the list, `failed` a sound that did not start. */
  state: Readable<PickerSoundState>;
}

/** Banner kinds in priority order, highest first (04 section 5.2). */
export type HomeBanner =
  | { kind: 'storage-loss' }
  | { kind: 'mic-off' }
  | { kind: 'calibrate'; seconds: number }
  | { kind: 'level-up'; instrumentId: string; from: number; to: number };

export const BANNER_PRIORITY: readonly HomeBanner['kind'][] = ['storage-loss', 'mic-off', 'calibrate', 'level-up'];

export interface HomeServices {
  configs: Configs;
  /** `countEligible` from corpus/ with the manifest and configs bound (04 section 5.2). */
  countEligible(instrumentId: string, level: number, meter: string | null): number;
  /** The browser whose steps the blocked-microphone notice gives (as onboarding). Omitted: Chromium's. */
  micBrowser?: MicBrowser;
  settings: Writable<AppSettings>;
  profile: Readable<PlayerProfile | undefined>;
  today: Readable<TodayStats>;
  /** Banners that apply now, any order; Home shows the highest-priority one. */
  banners: Readable<readonly HomeBanner[]>;
  dismissBanner(kind: HomeBanner['kind']): void;
  /** Accept a level-up offer (moves the instrument up). */
  moveUp(instrumentId: string, to: number): void;
  /** The session's view store, for empty-pool suggestions after a failed selection. */
  session?: StoreApi<SessionView>;
  /** The profile's local day, YYYY-MM-DD (PlatformServices.localDay). */
  localDay(): string;
  /**
   * Called by Start with the final settings, after they are saved. Return true when handled (the default navigates
   * to the scan).
   */
  onStart?(settings: PracticeSettings): boolean | void;
  /**
   * "Hear the tempo" on the tempo row (05 §9.1, §9.5): one bar of the chosen metronome sound at `bpm`, downbeat
   * accented if on. Call from the click (it unlocks audio). Absent: the button is not shown.
   */
  hearTempo?(bpm: number, beatsPerBar: number): Promise<void>;
  /** A range-picture note button ("Hear C3"): that sounding MIDI note for 1 s. Call from the click. */
  playNote?(concertMidi: number): Promise<void>;
  /** Stops any sound at once (leaving the screen, pressing a playing button again). */
  stopSounds?(): void;
  /** What is sounding now (the playing state of the sound buttons). */
  sounds?: StoreApi<SoundView>;
  /**
   * Can Ranked be chosen (05 §4.5, §5.8): the `calibration-unmeasured` gate predicate for the route plus the
   * microphone. `block` names the visible reason: `mic` ("Turn on microphone") first, then `calibration`.
   */
  rankedAvailability?: Readable<RankedAvailability>;
  /** One answer to "is this setup calibrated?" (round 2, 01-ux §4). Replaces the calibrate banner. */
  calibrationStatus?: Readable<CalStatus>;
  /** The last try, or null before the first one. */
  lastTry?: Readable<LastTry | null>;
  pickerSound?: PickerSound;
  /** Opens "Match a note" (`#/match`). */
  openMatch?(): void;
  /** `config/scales.json` (PLAN ruling 68). Without it, or for an instrument with no set, there is no Scales entry. */
  scales?: ScalesConfig | null;
  /**
   * Starts a scale try (PLAN ruling 68): prepares the scale at `bpm` (null: its usual tempo) and goes straight to the
   * read-through, which Practice opens next. `keep` (R90, Start at a scales difficulty with "Keep my score" ticked) makes it a
   * kept score, ranked like any try while it stays eligible; the Warm up entry never passes it. Call from the click.
   */
  startScale?(scaleId: string, bpm: number | null, keep?: boolean): void;
  /**
   * The scale Start runs at a scales difficulty for the instrument (R89, R91): the first of that difficulty's set,
   * then the next one after a passing try at the last one (the same wrap-round order as "Next scale"). `level` absent:
   * the first scales difficulty. Null or omitted: the first.
   */
  scaleToday?(instrumentId: string, level?: number): string | null;
  /** "Turn on microphone": turns listening on and runs the permission request. Call from the click. */
  turnOnMic?(): Promise<{ ok: boolean }>;
  /**
   * "Find my difficulty" (round 3, R75): starts placement for the chosen instrument and prepares its first ranked
   * piece; the screen then opens the cover. Omitted: no link.
   */
  startPlacement?(): void;
  /**
   * Unseen pieces a ranked try at `level` could still serve for the instrument (R77). Zero: Home and results offer the
   * next difficulty. Omitted: never exhausted.
   */
  unseenRanked?(instrumentId: string, level: number): number;
}
