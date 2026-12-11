/**
 * The composition root's wiring (01 §4.2): one `PracticeSession`, the settings and profile values, and every screen's
 * services, bound into the route table. Browser globals stay in src/app/main.tsx, which builds the `AppRuntime` this
 * module takes; here only modules are wired.
 */
import { createElement, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import type { AudioBackend, ClockSeconds, KeyValue, PlatformCapabilities, PlatformServices, WorkerLike, MessagePortLike } from '../../core/platform.ts';
import type { AppSettings, AttemptRecord, AttributionsFile, Calibration, Configs, CorpusManifest, PlayerProfile, PracticeSettings, PreparedExcerpt, Rng, ScaleRef, ScalesConfig } from '../../core/types.ts';
import { InputLeases, MatchNoteService, PracticeSession, type PracticeSessionOptions, type RecordingBytes, type RankedAvailability, type SoundPrefs } from '../../session/index.ts';
import { KV_METRONOME } from '../../store/keys.ts';
import { metronomeSoundOf } from '../../core/click-sounds.ts';
import { countEligible, countUnseenRanked, nextScaleId, prefetchNeighbours, scaleSetFor, scaleSetLevel, scaleSetOf, scaleSetsFor } from '../../corpus/index.ts';
import { rulesLevelOf } from '../../rules/index.ts';
import { createProfile, postRevealSkipAllowed, respondToLevelOffer, setInstrumentLevel, startPlacement } from '../../grade/index.ts';
import { ghostPitch } from '../../follow/index.ts';
import { bindNotation, type FrameNotation } from '../../ui/score-frame/index.ts';
import type { ProgressBubbleServices } from '../progress-bubble/index.ts';
import { MetronomeController, metronomeRange, type MetronomeServices } from '../metronome/index.ts';
import type { TunerServices } from '../tuner/index.ts';
import { createRouteTable, type RouteDef, type ScreenOverrides } from '../routes.tsx';
import type { ScreenComponent, ScreenProps } from '../route-types.ts';
import { creditsScreenOverrides } from '../screens/about/index.ts';
import { CalibrationScreen, CalibrationServicesProvider, type CalibrationServices } from '../screens/calibration/index.ts';
import { historyScreenOverrides } from '../screens/history/index.ts';
import { homeScreenOverrides, type HomeBanner, type HomeServices, type LastTry, type PickerSound, type PickerSoundState, type Readable, type TodayStats } from '../screens/home/index.ts';
import { OnboardingScreen, OnboardingServicesProvider, type MicOutcome, type OnboardingResult, type OnboardingServices } from '../screens/onboarding/index.ts';
import { progressScreenOverrides } from '../screens/progress/index.ts';
import { createReviewRenderer } from '../screens/results/review/index.ts';
import { resultsScreenOverrides, type ResultsServices, type ResultsSetupServices } from '../screens/results/index.ts';
import { practiceFlowScreenOverrides, type PracticeFlowServices } from '../screens/scan/index.ts';
import type { SettingsServices } from '../screens/settings/context.ts';
import type { SettingsSoundServices } from '../screens/settings/services.ts';
import type { AttemptServices } from '../screens/history/index.ts';
import { tipsScreenOverrides, type TipsServices } from '../screens/sheets/index.ts';
import { classifyMicError, type MicBrowser } from '../screens/states/index.ts';
import type { DiagnosticsServices } from '../screens/states/services.ts';
import type { SettingsDiagnosticsServices } from '../screens/settings/services.ts';
import { matchScreenOverrides, type MatchServices } from '../screens/match/index.ts';
import { tryTitle } from '../screens/scales/index.ts';
import type { SaveOutcome } from '../../core/save-file.ts';
import type { NativeCalibration } from '../../platform/native/calibration.ts';
import { adoptingLegacyCalibrations, createCalibrationServices, type CalibrationBackendExtras } from './calibration-services.ts';
import { calibrationStatus as computeCalStatus, KV_CAL_LAST_FAILURE, type CalFailure, type CalStatus } from './calibration-status.ts';
import { createChangesBacking } from './changes-backing.ts';
import { createInputPicker } from './input-picker.ts';
import { createOutputPicker } from './output-picker.ts';
import { countTries, reachedBarOne } from './tries.ts';
import { readBeatLineOffset } from '../../store/settings-read.ts';
import { createChartStore, memoryPages, type PageBlobs } from '../../store/charts.ts';
import { chordsScreenOverrides, type ChartInstrument, type ChordsServices, type ProgressionSound, type ProgressionState } from '../screens/chords/index.ts';
import { createValue, derived, fromStore, jsonEqual, type Value } from './values.ts';

/** Backend members beyond the frozen seam (WebAudioBackend has them). */
export type AppBackend = AudioBackend &
  CalibrationBackendExtras & {
    setInputEnabled?(on: boolean): void;
    close?(): Promise<void>;
  };

/** What src/app/main.tsx hands the wiring: the browser side, already built. */
export interface AppRuntime {
  platform: PlatformServices & { audio: AppBackend };
  capabilities: PlatformCapabilities;
  configs: Configs;
  /** `config/scales.json`, validated (PLAN ruling 68). Absent or null: no Scales entry. */
  scales?: ScalesConfig | null;
  manifest: CorpusManifest;
  /** The page pictures of saved Guitar chords charts (PLAN R87). Absent: kept in memory for the session. */
  chartPages?: PageBlobs;
  workerFactory: () => WorkerLike;
  createCaptureChannel?: () => { port1: MessagePortLike; port2: unknown };
  /** The shell's log folder (started with `SR_DIAG_DIR`): every try's diagnostics file goes there, with its sound. Absent otherwise. */
  traceSink?: (fileName: string, data: string | Uint8Array) => Promise<void>;
  /** Where the player's recordings of their tries are kept (device-local); absent: Listen plays the written music. */
  recordings?: RecordingBytes;
  /** The native calibration service (AUDIO-DESIGN section 5); absent on the web, where nothing changes. */
  nativeCalibration?: NativeCalibration | null;
  /** The shell's loopback player page for chord clips (its address; starts the listener on first use). Absent on the web. */
  videoHost?: () => Promise<string>;
  settings: AppSettings;
  profile: PlayerProfile | undefined;
  storageLost: boolean;
  /** Writes a fresh install marker after an import, a delete or a dismissed storage-loss card. */
  acknowledgeStorageLoss(): Promise<void>;
  /** `requestPersistOnce` after the first completed attempt (05 W12). */
  attemptCompleted(): void;
  /** Debug field pruning, called now and then (01 §6.5). */
  pruneDebug(): void;
  /** Local day of an ISO time (the device's time zone). */
  localDayOf(iso: string): string;
  rng: Rng;
  /** The practice session's own generator (excerpt choice); `rng` when absent. The end-to-end tests seed it. */
  sessionRng?: Rng;
  timers: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(h: unknown): void; setInterval(fn: () => void, ms: number): unknown; clearInterval(h: unknown): void };
  idle(run: () => void): void;
  micBrowser: MicBrowser;
  storageUsed?(): Promise<number | null>;
  /** Saves a file (the save seam, `core/save-file.ts`). A rejection means it was not saved; `cancelled` means the player closed the save dialog. */
  download(name: string, text: string): void | Promise<SaveOutcome | void>;
  keepAwake: { enterResults(): void; leaveResults(): void; leavePractice(): void; touch(): void };
  wakeLockFailed?: Readable<boolean>;
  /** Called on every session state (interruption policy, keep-awake idle). */
  onSessionState?(state: PracticeSession['state']): void;
  versions: { app: string; build: string; core: string };
  iosBeta: boolean;
  /** `?testClock=1` (01 §13.4): RTL 0, calibration skipped. */
  testClock: boolean;
  dev: boolean;
  rightsContact?: string;
  /** Opens a route path (`/match`); the hash router's `navigate`. Absent: "Match a note" entries do nothing. */
  navigate?(path: string): void;
  /** Build-time variables (`import.meta.env`); tests pass their own. */
  env?: Readonly<Record<string, unknown>>;
}

/**
 * The diagnostics button's build-time variable (round 2, 06-plan §4). The microphone-audio opt-in is shown in every
 * build (PLAN ruling 64): it is not behind a build variable, so `VITE_DIAG_SOUND_OPTIN` is no longer read.
 */
export function readDiagnosticsEnv(env: Readonly<Record<string, unknown>>): { supportAddress: string | null; soundOptInShown: boolean } {
  const addr = env['VITE_SUPPORT_EMAIL'];
  const supportAddress = typeof addr === 'string' && addr.trim() !== '' ? addr.trim() : null;
  return { supportAddress, soundOptInShown: true };
}

export interface ComposedApp {
  table: readonly RouteDef[];
  settings: Readable<AppSettings>;
  session: PracticeSession;
  /** The path to open at start-up: onboarding on a first run. */
  initialPath(currentPath: string): string | null;
  /** The screens' services, as bound into the table (tests and the dev tools read them). */
  services: {
    home: HomeServices;
    onboarding: OnboardingServices;
    flow: PracticeFlowServices;
    results: ResultsServices & ResultsSetupServices;
    tips: TipsServices;
    calibration: CalibrationServices;
    settings: SettingsServices & SettingsSoundServices & SettingsDiagnosticsServices;
    history: AttemptServices;
    match: MatchServices;
  };
  /** The Tuner in the app bar (its own pitch-engine instance, on the app's one set of microphone leases). */
  tuner: TunerServices;
  /** The Metronome in the app bar (the backend's Metronome scheduler, driven from the audio clock). */
  metronome: MetronomeServices;
  /** The Progress bubble in the app bar: the profile (kept current after every try) and the rank table. */
  progress: ProgressBubbleServices;
  /**
   * Closes audio for the interruption policy (05 W2), in place of `audio.close()`: the session lets go, and what is
   * actually closed depends on who still uses audio. `hidden` (the page went away) always closes the microphone;
   * leaving Practice and the results idle timeout close it only when no other feature holds it. The output stays open
   * while the Metronome runs.
   */
  closeAudio(cause: AudioCloseCause): Promise<void>;
  dispose(): void;
}

/** Why the interruption policy closes audio: the page went away, or nothing in Practice needs it any more. */
export type AudioCloseCause = 'hidden' | 'idle';

const PRACTICE_PATHS = /^\/practice\//;

/** Every new player starts here (round 3, R75). */
const START_LEVEL = 1;

/** The status route while the microphone was changed and the new route is not known yet: no calibration is stored under it. */
const PENDING_INPUT_ROUTE = 'input-changed';

export function composeApp(rt: AppRuntime): ComposedApp {
  const { configs: cfg, manifest } = rt;
  const repos = rt.platform.repos;
  // Native only: every unlock and route event first marks a calibration stale when the reported latency moved (R86).
  const guardedNative = <A extends AudioBackend>(a: A): A => (rt.nativeCalibration ? rt.nativeCalibration.guarded(a, () => void refreshCalibrations().catch(() => undefined)) : a);
  // A calibration stored under a route's pre-round-2 key is adopted before anything reads the route (R2-03, cause 5).
  const platform: AppRuntime['platform'] = {
    ...rt.platform,
    audio: guardedNative(adoptingLegacyCalibrations(rt.platform.audio, repos, () => void refreshCalibrations().catch(() => undefined))),
  };
  const kv: KeyValue = platform.kv;

  // ---- values ------------------------------------------------------------------------------------
  const settings: Value<AppSettings> = createValue(rt.settings, (next) => {
    void repos.settings.put(next).catch(() => undefined);
  });
  const profile: Value<PlayerProfile | undefined> = createValue(rt.profile);
  const dismissed = createValue<readonly HomeBanner['kind'][]>([]);
  const storageLost = createValue(rt.storageLost);
  const calibrations = createValue<readonly Calibration[]>([]);
  const calFailure = createValue<CalFailure | null>(null);
  // The session's open route, refreshed on every state change; null falls back to the declared output mode. A route
  // opened for another output mode does not count (its key includes the mode; round 3, R79).
  const currentRouteKey = createValue<string | null>(null);
  const routeKeyNow = (): string | null => session.routeKeyFor(settings.get().practice.outputMode);
  const today = createValue<TodayStats>({ takes: 0, ranked: 0, xp: 0, tries: 0 });
  const lastTry = createValue<LastTry | null>(null);
  const sessionAttempts: AttemptRecord[] = [];
  const latestScale = new Map<string, { scaleId: string; score: number | null }>();
  /**
   * The scale Start runs at a scales difficulty (R89; R91: 1 simple scales, 2 harder scales): the set's first scale,
   * then the next one in the set (wrapping, as "Next scale" does) once the last try at a scale of that set passed (a C
   * or better, `grading.passGrade`), else that scale again. `latestScale` holds the newest scale try per set.
   */
  const scaleToday = (instrumentId: string, level?: number): string | null => {
    const set = scaleSetFor(scales, instrumentId, level);
    if (!set || !scales) return null;
    const last = latestScale.get(`${instrumentId}|${scaleSetLevel(scales, set)}`);
    if (!last || !set.scales.some((x) => x.id === last.scaleId)) return set.scales[0]?.id ?? null;
    const pass = cfg.grading.grades.scale.find((g) => g.grade === cfg.grading.grades.passGrade)?.minScore ?? 70;
    return last.score !== null && last.score >= pass ? nextScaleId(set, last.scaleId) : last.scaleId;
  };

  // Every "Hear it" sound reads the player's settings as they are now (Settings can change them between takes).
  const soundPrefs = (): SoundPrefs => {
    const p = settings.get().practice;
    return { sound: metronomeSoundOf(p.clickTimbre), accent: p.accentFirstBeat ?? true, a4Hz: p.a4Hz, listening: p.listening };
  };
  const scales = rt.scales ?? null;
  // One owner for the microphone: the session, Match a note ("Hear you" too), the Tuner and the timing check all take
  // a lease here, and only this registry closes the microphone.
  const input = new InputLeases(platform.audio);
  const sessionOptions: PracticeSessionOptions = {
    soundPrefs,
    scales,
    input,
    appVersion: rt.versions.app,
    coreVersion: rt.versions.core,
    appBuild: rt.versions.build,
    rng: rt.sessionRng ?? rt.rng,
    timers: rt.timers,
    dev: rt.dev,
    ...(rt.createCaptureChannel ? { createCaptureChannel: rt.createCaptureChannel } : {}),
    ...(rt.testClock ? { rtlOverrideMs: 0 } : {}),
    ...(rt.traceSink ? { traceSink: rt.traceSink } : {}),
    ...(rt.recordings ? { recordings: rt.recordings } : {}),
  };
  const session = new PracticeSession({ platform, configs: cfg, manifest, workerFactory: rt.workerFactory }, sessionOptions);
  // Beat line timing (PLAN R70): every visual on the heard clock moves by the player's offset; sounds never do.
  const visualOffsetSec = (): number => readBeatLineOffset(settings.get().display.beatLineOffsetMs) / 1000;
  session.setVisualOffsetMs(visualOffsetSec() * 1000);

  const refreshToday = async (): Promise<void> => {
    const day = platform.localDay();
    const recent = await repos.attempts.recent(200);
    const todays = recent.filter((a) => rt.localDayOf(a.createdAt) === day);
    today.set({
      takes: todays.length,
      ranked: todays.filter((a) => a.score?.ranked === true).length,
      xp: todays.reduce((n, a) => n + (a.score?.xp.total ?? 0), 0),
      tries: countTries(todays),
    });
    // The newest scale try per instrument, for the scale Start runs at difficulty 1 (R89).
    latestScale.clear();
    for (const a of [...recent].sort((x, y) => y.createdAt.localeCompare(x.createdAt))) {
      if (a.kind !== 'scale' || !a.scale || !scales) continue;
      const set = scaleSetOf(scales, a.instrumentId, a.scale.id);
      const slot = set ? `${a.instrumentId}|${scaleSetLevel(scales, set)}` : null;
      if (slot && !latestScale.has(slot)) latestScale.set(slot, { scaleId: a.scale.id, score: a.score?.score ?? null });
    }
    // The newest try that reached bar 1 (newest first by time, whatever order the store answers in).
    const newest = [...recent].filter(reachedBarOne).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const next: LastTry | null = newest
      ? { id: newest.id, excerptId: newest.excerptId, title: tryTitle(newest), grade: newest.score?.grade ?? null, score: newest.score?.score ?? null }
      : null;
    if (!jsonEqual(next, lastTry.get())) lastTry.replace(next);
  };
  const refreshCalibrations = async (): Promise<void> => {
    calibrations.replace(await repos.calibrations.all());
    try {
      const f = await kv.get(KV_CAL_LAST_FAILURE);
      const next = f && typeof f === 'object' && !Array.isArray(f) ? (f as unknown as CalFailure) : null;
      if (!jsonEqual(next, calFailure.get())) calFailure.replace(next);
    } catch {
      /* the status then reads "not calibrated" */
    }
    await refreshAvailability();
  };
  // Ranked availability for Home (05 §4.5, §5.8; R79). Until the first check resolves it is unknown (not available,
  // no block): Home then shows Practice, because nothing may say Ranked before the check agrees.
  const rankedAvailability = createValue<RankedAvailability>(settings.get().practice.listening ? { available: false, block: null } : { available: false, block: 'mic' });
  let availabilityGen = 0;
  const refreshAvailability = async (): Promise<void> => {
    const gen = ++availabilityGen;
    const p = settings.get().practice;
    const a = await session.rankedAvailability({ listening: p.listening, outputMode: p.outputMode });
    if (gen !== availabilityGen) return;
    // One predicate with the start of the try (R79): ?testClock=1 no longer shows Ranked without a calibration.
    if (!jsonEqual(a, rankedAvailability.get())) rankedAvailability.replace(a);
  };
  void refreshToday().catch(() => undefined);
  void refreshCalibrations().catch(() => undefined);

  const saveProfile = async (p: PlayerProfile): Promise<void> => {
    await repos.profile.put(p);
    profile.replace(p);
    session.invalidateProfile();
  };
  const changeProfile = (f: (p: PlayerProfile) => PlayerProfile): void => {
    const p = session.currentProfile ?? profile.get();
    if (!p) return;
    void saveProfile(f(p)).catch(() => undefined);
  };
  const setPracticeLevel = (instrumentId: string, level: number): void => {
    const s = settings.get();
    if (s.practice.instrumentId === instrumentId && s.practice.level !== 'random') settings.set({ ...s, practice: { ...s.practice, level } });
  };

  // Keep the profile, today and the attempt list current after every take (04 section 5.7).
  let sawCompleted = false;
  const unsubs: (() => void)[] = [];
  let lastAvailabilityKey = '';
  unsubs.push(
    settings.subscribe(() => {
      session.setVisualOffsetMs(visualOffsetSec() * 1000);
      const p = settings.get().practice;
      const key = `${p.listening}|${p.outputMode}`;
      if (key === lastAvailabilityKey) return;
      lastAvailabilityKey = key;
      void refreshAvailability().catch(() => undefined);
    }),
  );
  unsubs.push(
    session.events.on((e) => {
      if (e.type === 'record') {
        // The every-10 session summary counts excerpt tries; scales are drill outside it (PLAN ruling 68).
        if (e.record.kind !== 'scale') sessionAttempts.push(e.record);
        const p = session.currentProfile;
        if (p) profile.replace(p);
        void refreshToday().catch(() => undefined);
        if (e.record.endReason === 'complete' && !sawCompleted) {
          sawCompleted = true;
          rt.attemptCompleted();
        }
      } else if (e.type === 'progress') {
        const p = session.currentProfile;
        if (p) profile.replace(p);
        for (const ev of e.events) if (ev.type === 'level-up-auto' || ev.type === 'placement-step' || ev.type === 'placement-done') setPracticeLevel(ev.instrumentId, 'to' in ev ? ev.to : 'nextLevel' in ev ? ev.nextLevel : ev.level);
      } else if (e.type === 'error') {
        // The screen shows the code's message and the detail line; the console keeps the whole error and its cause.
        console.error(`Session error (${e.code}): ${e.detail ?? ''}`, session.lastError ?? undefined, session.lastError?.cause ?? undefined);
      } else if (e.type === 'state') {
        currentRouteKey.set(session.routeKey);
        const pending = inputPending.get();
        // The first route the session knows after the choice settles it, even when it is the one it had before.
        if (pending && session.routeKey !== null) inputPending.set(null);
        rt.onSessionState?.(e.state);
        // A take ends with a route known and perhaps a calibration marked stale (05 W7, R31).
        if (e.state === 'results' || e.state === 'covered' || e.state === 'scanning') void refreshAvailability().catch(() => undefined);
        if (e.state === 'results') rt.keepAwake.enterResults();
        else if (e.prev === 'results') rt.keepAwake.leaveResults();
      }
    }),
  );

  // ---- shared helpers ------------------------------------------------------------------------------
  const loadNotation = (): Promise<FrameNotation> => import('../../notation/index.ts').then((m) => bindNotation(m));
  let attributions: Promise<AttributionsFile> | null = null;
  const loadAttributions = (): Promise<AttributionsFile> => {
    attributions ??= platform.assets.getJson<AttributionsFile>(`corpus/v1/${manifest.attributions.file}`);
    attributions.catch(() => {
      attributions = null;
    });
    return attributions;
  };
  /**
   * The settings a try is prepared with. Ranked is always at the player's own difficulty (round 3, R76): every ranked
   * try from Home, results or "Practise instead" enters the level window. Placement steps through its own levels.
   */
  const servedSettings = (s: PracticeSettings): PracticeSettings => {
    if (s.mode !== 'ranked') return s;
    const own = (session.currentProfile ?? profile.get())?.instruments[s.instrumentId];
    return own && !own.placement && own.level !== s.level ? { ...s, level: own.level } : s;
  };
  /** Starts a scale try: straight to the read-through, with audio opened in the same gesture (see `home.startScale`). */
  const startScaleTry = (scaleId: string, bpm: number | null, keep: boolean): void => {
    session.stopSounds();
    session.prepareScale(scaleId, settings.get().practice, bpm ?? undefined, { keep }).catch(() => undefined);
    // The click is the gesture that shows the music (no cover), so audio opens here, as "Show the music" opens it for
    // an excerpt (05 W1). The scale is already on screen: prepareScale is synchronous up to the scan.
    session.ensureAudio().catch(() => undefined);
  };
  /** Starts a "Play the changes" drill: the same route as a scale try, with audio opened in the same gesture. */
  const startChangesTry = (ref: ScaleRef, bpm: number): void => {
    session.stopSounds();
    // The backing's piano loads while the player reads the drill; the try never waits for it.
    if (ref.changes?.backing) {
      try {
        void platform.audio.prepareSound('piano').catch(() => undefined);
      } catch {
        /* the additive voice plays instead */
      }
    }
    session.prepareChanges(ref, settings.get().practice, bpm).catch(() => undefined);
    session.ensureAudio().catch(() => undefined);
  };
  /**
   * Prepare the next try for the current settings; the scan screen follows the session's state. At a scales difficulty
   * (PLAN R91: 1 simple scales, 2 harder scales, for an instrument with a set there) the next try is that
   * difficulty's scale, wherever it was asked from: setup's "Start my first scale", "Next" after a piece, a finished
   * placement. Placement's own pieces are always pieces.
   */
  const prepareNext = (requested: PracticeSettings = settings.get().practice): void => {
    const s = servedSettings(requested);
    const level = typeof s.level === 'number' ? s.level : null;
    const placing = (session.currentProfile ?? profile.get())?.instruments[s.instrumentId]?.placement;
    const scaleId = level !== null && !placing && scaleSetFor(scales, s.instrumentId, level) ? scaleToday(s.instrumentId, level) : null;
    if (scaleId !== null) {
      startScaleTry(scaleId, null, s.mode === 'ranked');
      return;
    }
    session.prepare(s).catch(() => undefined);
    // The corpus is tagged with the levels of `levels.json`: fetch the chunks of the level this difficulty uses.
    if (level !== null) rt.idle(() => void prefetchNeighbours(manifest, rulesLevelOf(cfg, level), platform.assets, rt.idle));
  };
  const reducedMotion = (): boolean => {
    const m = settings.get().accessibility.reduceMotion;
    if (m === 'on' || m === 'off') return m === 'on';
    // "Use the system setting": the operating system's preference (the beat line steps, page turns do not fade).
    return document.documentElement.getAttribute('data-motion') === 'reduced' || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };
  const highContrast = (): boolean => settings.get().accessibility.highContrast;

  // ---- the microphone the player chose (Calibration and Settings pick it; the choice is kept in `kv`) ------------
  // A changed microphone is a changed route, so timing reads as not calibrated for it until it is. With the engine open
  // the new route is known at once (the session saw it); with nothing open it is not, and until a route is known again
  // or a calibration is stored the status must not claim the old microphone's calibration for the new one.
  const inputPending = createValue<{ from: string | null } | null>(null);
  const micPicker = createInputPicker({
    audio: platform.audio,
    kv,
    afterChoose(route) {
      if (route) {
        inputPending.set(null);
        currentRouteKey.set(session.routeKey);
      } else inputPending.set({ from: session.routeKey });
    },
  });

  // ---- calibration ---------------------------------------------------------------------------------
  const calibrationBase: CalibrationServices = createCalibrationServices({
    audio: platform.audio,
    capabilities: rt.capabilities,
    configs: cfg,
    kv,
    ...(rt.nativeCalibration ? { native: rt.nativeCalibration } : {}),
    rng: rt.rng,
    settings,
    saveSettings: (s) => settings.set(s),
    async saveCalibration(c: Calibration) {
      await repos.calibrations.put(c);
      inputPending.set(null);
      await refreshCalibrations();
    },
    clockWall: () => platform.clockWall(),
    timers: rt.timers,
    inputs: micPicker,
    download: (n, t) => rt.download(n, t),
    appBuild: rt.versions.build,
  });
  /**
   * A timing check holds the microphone and the capture for its whole run: the Tuner is unavailable and the Metronome
   * stops (its clicks would be measured). The microphone the screen opened earlier is opened again if the Tuner or
   * Match a note closed it in between; this runs inside the press that starts the check.
   */
  const whileCalibrating = async <T>(run: () => Promise<T>): Promise<T> => {
    const lease = input.acquire('calibration', { capturing: true });
    try {
      await input.reopen();
      return await run();
    } finally {
      lease.release();
      // A failed run writes `cal:lastFailure`; the status reads it again once a run ends.
      void refreshCalibrations().catch(() => undefined);
    }
  };
  const calibration: CalibrationServices = {
    ...calibrationBase,
    runLoopback: (o) => whileCalibrating(() => calibrationBase.runLoopback(o)),
    runPlayAlong: (o) => whileCalibrating(() => calibrationBase.runPlayAlong(o)),
  };

  // ---- shared sound services (05 §9) -------------------------------------------------------------
  const sounds = session.sounds;
  const stopSounds = (): void => session.stopSounds();
  const playNote = (midi: number): Promise<void> => session.playNote(midi);
  const requestMic = (): Promise<MicOutcome> => {
    platform.audio.setInputEnabled?.(true);
    let p: Promise<unknown>;
    try {
      p = platform.audio.unlock();
    } catch (e) {
      p = Promise.reject(e);
    }
    return p.then(
      () => ({ ok: true }),
      (e: unknown) => ({ ok: false, problem: classifyMicError(e) }),
    );
  };

  // ---- calibration status, diagnostics, picker sound, match ------------------------------------------
  // One status for Practice, the read-through, Results and Settings: the session's open route when known, else the
  // declared output mode (01-ux §4); it agrees with `rankedAvailability` for the same route and mode.
  const calibrationStatus: Readable<CalStatus> = derived(
    [calibrations, calFailure, settings, currentRouteKey, inputPending],
    (): CalStatus =>
      computeCalStatus({
        calibrations: calibrations.get(),
        // A microphone was chosen while no route was known: no stored calibration is for it yet.
        routeKey: inputPending.get() !== null ? PENDING_INPUT_ROUTE : currentRouteKey.get() === null ? null : routeKeyNow(),
        maxRtlMs: cfg.grading.ranked.maxRtlMs,
        outputMode: settings.get().practice.outputMode,
        lastFailure: calFailure.get(),
        now: Date.parse(platform.clockWall()),
        localDay: (ms) => rt.localDayOf(new Date(ms).toISOString()),
      }),
    jsonEqual,
  );
  const denv = readDiagnosticsEnv(rt.env ?? (import.meta.env as Readonly<Record<string, unknown>>));
  const diagnostics: DiagnosticsServices = {
    supportAddress: denv.supportAddress,
    soundOptInShown: denv.soundOptInShown,
    exportTry: async (id) => await session.exportAttempt(id),
    exportLast: async () => await session.exportLastTry(),
    exportRecent: async () => await session.exportRecentTries(),
    settings: () => session.diagnosticsSettings(),
    setSettings: (s) => session.setDiagnosticsSettings(s),
    ...(rt.traceSink ? { autoSaved: true } : {}),
    // The answer is passed on: the dialog closes only for a save that happened, and says so for a cancelled or failed one.
    download: (name, text) => Promise.resolve(rt.download(name, text)),
  };
  // "Play my range": which instrument and note sound comes from the session's sound view.
  const pickerState: Readable<PickerSoundState> = fromStore(
    session.sounds,
    (v): PickerSoundState => ({
      playing: v.playing === 'range' ? (v.instrumentId ?? null) : null,
      index: v.playing === 'range' && v.caption?.kind === 'range-note' ? v.caption.index : null,
      failed: v.failed,
    }),
  );
  const pickerSound: PickerSound = {
    play: (instrumentId, midis) => session.playRange(instrumentId, midis),
    stop: () => session.stopSounds(),
    prepare(instrumentId) {
      void session.prepareSound(instrumentId).catch(() => undefined);
    },
    state: pickerState,
  };
  const matchService = new MatchNoteService({
    audio: platform.audio,
    cfg,
    workerFactory: rt.workerFactory,
    ...(rt.createCaptureChannel ? { createCaptureChannel: rt.createCaptureChannel } : {}),
    a4Hz: () => settings.get().practice.a4Hz,
    // Settings › Display › Pitch needle (round 3): display only, read by the pitch mode alone (never a take, T15).
    steadiness: () => settings.get().display.pitchSteadiness,
    input,
  });
  // The Tuner has a pitch engine of its own on the same leases: it is unavailable while another feature captures, it
  // gives way at once when one starts, and closing it stops only its own capture (the microphone closes when nobody
  // else holds it). It plays nothing, so it never stops a sound.
  const tunerEngine = new MatchNoteService({
    audio: platform.audio,
    cfg,
    workerFactory: rt.workerFactory,
    ...(rt.createCaptureChannel ? { createCaptureChannel: rt.createCaptureChannel } : {}),
    a4Hz: () => settings.get().practice.a4Hz,
    input,
    user: 'tuner',
    revocable: true,
  });
  // The page is hidden: the microphone is closed (05 W2), so the Tuner is unavailable until the page is back.
  let pageHidden = false;
  const hiddenListeners = new Set<() => void>();
  unsubs.push(
    platform.lifecycle.onVisibility((visible) => {
      if (pageHidden === !visible) return;
      pageHidden = !visible;
      for (const l of [...hiddenListeners]) l();
    }),
  );
  const onHiddenChange = (cb: () => void): (() => void) => {
    hiddenListeners.add(cb);
    return () => void hiddenListeners.delete(cb);
  };
  const calibrating = (): boolean => input.heldBy('calibration');
  // iPhone and iPad suspend a hidden page's sound; everywhere else it plays on.
  const runsHidden = rt.capabilities.osFamily !== 'ios' && rt.capabilities.osFamily !== 'ipados';
  // The Metronome tops up a window of clicks on the backend's Metronome scheduler (`playMetronomeClicks`), in the
  // click sound and output route the practice settings name. Nothing else cancels that scheduler and its Stop cancels
  // nothing else. It stops for a try and for a timing check (its clicks would be heard by the microphone), and when
  // Listen, Hear bars or Hear the tempo start their own clicks.
  const audioOf = platform.audio;
  // Listen, Hear bars, Hear the tempo, "what we heard" and a click preview bring clicks of their own.
  // Block chords (Reharmonize) keep a tempo of their own, so they count here too: they and the Metronome never run together.
  const OWN_CLICKS: readonly (string | null)[] = ['listen', 'bar', 'tempo', 'heard', 'preview', 'chords'];
  const ownClicksPlaying = (): boolean => {
    const playing = session.sounds.getState().playing;
    return playing !== null && OWN_CLICKS.includes(playing);
  };
  const metronome = new MetronomeController({
    now: () => audioOf.now(),
    // Output only, as every sound control does: the microphone stays shut. Starting it over a sound that brings
    // clicks of its own stops that sound: whichever was pressed last plays.
    unlock: () => {
      if (ownClicksPlaying()) session.stopSounds();
      return session.unlockForSound().then(() => {
        audioOf.setOutputMode?.(settings.get().practice.outputMode);
      });
    },
    play: (times, accents) => {
      const sound = metronomeSoundOf(settings.get().practice.clickTimbre);
      return audioOf.playMetronomeClicks ? audioOf.playMetronomeClicks(times as ClockSeconds[], sound, accents) : audioOf.playClicks(times as ClockSeconds[], sound, accents);
    },
    cancel: () => (audioOf.stopMetronomeClicks ? audioOf.stopMetronomeClicks() : audioOf.stopSounds()),
    busy: () => session.inTake() || calibrating(),
    busyReason: () => (session.inTake() ? 'try' : 'listening'),
    onBusyChange: (cb) => {
      const offState = session.events.on((e) => (e.type === 'state' ? cb() : undefined));
      const offInput = input.subscribe(cb);
      return () => {
        offState();
        offInput();
      };
    },
    hidden: () => pageHidden,
    onHiddenChange,
    runsHidden,
    kv,
    kvKey: KV_METRONOME,
    range: metronomeRange(cfg),
    defaultAccent: () => settings.get().practice.accentFirstBeat ?? true,
    every: (fn, ms) => {
      const h = rt.timers.setInterval(fn, ms);
      return () => rt.timers.clearInterval(h);
    },
  });
  void metronome.load();
  // The Metronome stops when one of those sounds starts (a count-in bar, another tempo), and does not come back by
  // itself.
  let soundPlaying: string | null = session.sounds.getState().playing;
  unsubs.push(
    session.sounds.subscribe((v) => {
      if (v.playing === soundPlaying) return;
      soundPlaying = v.playing;
      if (ownClicksPlaying()) metronome.stop();
    }),
  );
  const tunerBusy = (): boolean => pageHidden || input.capturingBesides('tuner');
  const tunerServices: TunerServices = {
    service: {
      listenAny: (...a) => tunerEngine.listenAny(...a),
      stop: () => tunerEngine.stop(),
    },
    instrument: () => cfg.instrumentById[settings.get().practice.instrumentId] ?? Object.values(cfg.instrumentById)[0]!,
    a4Hz: () => settings.get().practice.a4Hz,
    // The Tuner takes its lease in the press that opens the microphone, so a close before the microphone has opened
    // still lets go of it.
    requestMic: () => {
      tunerEngine.claim();
      return requestMic();
    },
    busy: tunerBusy,
    // A try (its read-through when it starts by itself) holds the `try` lease; anything else capturing is listening.
    busyReason: () => (input.capturing('try') ? 'try' : 'listening'),
    onBusyChange: (cb) => {
      const offInput = input.subscribe(cb);
      const offHidden = onHiddenChange(cb);
      return () => {
        offInput();
        offHidden();
      };
    },
  };
  /** See `ComposedApp.closeAudio`. */
  const closeAudio = async (cause: AudioCloseCause): Promise<void> => {
    // The session lets go first (never during a try: a try is voided by the session itself, and keeps its lease).
    session.audioClosed();
    const audio = platform.audio;
    if (cause === 'hidden') {
      input.closeNow();
      // Where a hidden page's sound is suspended the Metronome stops now, cleanly, before the output goes.
      if (!runsHidden) metronome.stop();
    } else if (!input.closeIfFree()) return;
    // The microphone is closed. The output closes too unless the Metronome is still running on it.
    if (metronome.getSnapshot().running) return;
    input.noteClosed();
    await audio.close?.();
  };
  // The output device the player chose (native). Open audio was closed by the backend for the change: everything that
  // held it lets go, as when the page is hidden, and the next start opens the chosen device with its own route key.
  const outputPicker = createOutputPicker({
    audio: platform.audio,
    kv,
    afterChoose(closed) {
      if (!closed) return;
      session.audioClosed();
      input.closeNow();
      metronome.stop();
      input.noteClosed();
      currentRouteKey.set(null);
    },
  });
  const openMatch = (): void => rt.navigate?.('/match');

  // ---- home ----------------------------------------------------------------------------------------
  const banners = derived<readonly HomeBanner[]>(
    [storageLost, settings, dismissed],
    () => {
      const out: HomeBanner[] = [];
      const off = dismissed.get();
      if (storageLost.get() && !off.includes('storage-loss')) out.push({ kind: 'storage-loss' });
      // The "calibrate" banner is gone (round 2): the calibration status line says it (01-ux §4).
      if (!settings.get().practice.listening && !off.includes('mic-off')) out.push({ kind: 'mic-off' });
      return out;
    },
    jsonEqual,
  );
  const home: HomeServices = {
    configs: cfg,
    micBrowser: rt.micBrowser,
    countEligible: (instrumentId, level, meter) => countEligible(manifest, instrumentId, level, meter, cfg),
    settings,
    profile,
    today,
    banners,
    dismissBanner(kind) {
      dismissed.set([...dismissed.get(), kind]);
      if (kind === 'storage-loss') {
        storageLost.set(false);
        void rt.acknowledgeStorageLoss().catch(() => undefined);
      }
    },
    moveUp(instrumentId, to) {
      changeProfile((p) => (p.instruments[instrumentId]?.pendingOffer ? respondToLevelOffer(p, instrumentId, true, cfg).profile : setInstrumentLevel(p, instrumentId, to, cfg)));
      setPracticeLevel(instrumentId, to);
    },
    session: session.view,
    localDay: () => platform.localDay(),
    onStart(s) {
      // "Start" stops any sound first (05 §9.3).
      session.stopSounds();
      prepareNext(s);
      return false;
    },
    hearTempo: (bpm, beatsPerBar) => session.hearTempo(bpm, beatsPerBar),
    playNote,
    stopSounds,
    sounds,
    rankedAvailability,
    calibrationStatus,
    lastTry,
    pickerSound,
    openMatch,
    scales,
    scaleToday: (instrumentId, level) => scaleToday(instrumentId, level),
    startScale: (scaleId, bpm, keep) => startScaleTry(scaleId, bpm, keep === true),
    turnOnMic() {
      // Inside the click: the permission request must start in the gesture (05 W1).
      const p = requestMic();
      const s = settings.get();
      if (!s.practice.listening) settings.set({ ...s, practice: { ...s.practice, listening: true } });
      return p.then((r) => {
        void refreshAvailability().catch(() => undefined);
        return { ok: r.ok };
      });
    },
    // "Find my difficulty" on Home (round 3, R75): placement's ranked pieces, starting at its first level.
    startPlacement() {
      const s = settings.get();
      const p = session.currentProfile ?? profile.get();
      if (!p) return;
      const placed = startPlacement(p, s.practice.instrumentId, cfg);
      const next: PracticeSettings = { ...s.practice, mode: 'ranked', level: placed.firstLevel };
      settings.set({ ...s, practice: next });
      session.stopSounds();
      // The session reads the profile when it prepares: the placement must be stored first.
      void saveProfile(placed.profile).then(
        () => prepareNext(next),
        () => undefined,
      );
    },
    unseenRanked(instrumentId, level) {
      const p = session.currentProfile ?? profile.get();
      return countUnseenRanked(manifest, instrumentId, level, p?.seenGroups ?? {}, cfg);
    },
  };

  // ---- onboarding ----------------------------------------------------------------------------------
  // The saved position (round 3, R74): written on every step change, cleared when setup finishes.
  const savedProgress = settings.get().onboardingDone ? null : (settings.get().onboardingProgress ?? null);
  const onboarding: OnboardingServices = {
    capabilities: rt.capabilities,
    instruments: cfg.instruments.instruments,
    // Nothing is preselected on a first run (01-ux-review problem 13); a resumed setup keeps its choice.
    initial: { instrumentId: null, showBeta: settings.get().practicePrefs.showBeta },
    progress: savedProgress,
    saveProgress(p) {
      const s = settings.get();
      if (s.onboardingDone) return;
      if (jsonEqual(p ?? null, s.onboardingProgress ?? null)) return;
      const { onboardingProgress: _old, ...rest } = s;
      settings.set(p ? { ...rest, onboardingProgress: p } : rest);
    },
    placement: { excerpts: cfg.progression.placement.excerpts, minutes: Math.max(1, Math.round(cfg.progression.placement.excerpts * 1.5)) },
    levelCount: cfg.levels.levels.length,
    // PLAN R91: the first try after setup is a difficulty 1 scale for an instrument with a scale set there.
    startsWithScale: (instrumentId) => scaleSetFor(scales, instrumentId, START_LEVEL) !== null,
    countEligible: (instrumentId, level, meter) => countEligible(manifest, instrumentId, level, meter, cfg),
    levelDescription: (level) => cfg.levelByNumber[level]?.description ?? '',
    micBrowser: rt.micBrowser,
    requestMic,
    calibration,
    ...(outputPicker ? { outputs: outputPicker } : {}),
    openMatch,
    match: { service: matchService, cfg, micAllowed: () => platform.audio.permissionState().then((p) => p === 'granted'), requestMic },
    pickerSound,
    playNote,
    stopSounds,
    async finish(r: OnboardingResult) {
      const now = platform.clockWall();
      let p = profile.get() ?? createProfile(platform.idGen(), r.displayName, now, r.instrumentId, cfg);
      // Everyone starts at difficulty 1 (round 3, R75): no question, no placement here.
      // Setup run again from Settings keeps the difficulty an instrument already reached.
      const keptLevel = p.instruments[r.instrumentId]?.level ?? null;
      p = { ...p, displayName: r.displayName, activeInstrumentId: r.instrumentId };
      if (keptLevel === null) p = setInstrumentLevel(p, r.instrumentId, START_LEVEL, cfg);
      await saveProfile(p);
      const s = settings.get();
      // The same instrument again also keeps the practice difficulty chosen on Learn.
      const level = keptLevel === null ? START_LEVEL : s.practice.instrumentId === r.instrumentId ? s.practice.level : keptLevel;
      const { onboardingProgress: _done, ...rest } = s;
      // Ranked only when the microphone is on and a timing check was accepted (R79); otherwise Practice.
      const ranked = r.micAllowed && r.calibration === 'calibrated';
      const next: AppSettings = {
        ...rest,
        onboardingDone: true,
        practice: { ...s.practice, instrumentId: r.instrumentId, level, listening: r.micAllowed, mode: ranked ? 'ranked' : 'practice' },
        practicePrefs: { ...s.practicePrefs, showBeta: r.showBeta },
      };
      settings.set(next);
      await repos.settings.put(next);
      if (r.start === 'first-piece') {
        prepareNext(next.practice);
        return '/practice/scan';
      }
      return '/';
    },
  };

  // ---- practice flow ------------------------------------------------------------------------------
  const flow: PracticeFlowServices = {
    configs: cfg,
    session,
    view: session.view,
    loadNotation,
    settings,
    practiceInstead() {
      prepareNext({ ...settings.get().practice, mode: 'practice' });
    },
    skipLimitReached() {
      const p = session.currentProfile ?? profile.get();
      return p ? !postRevealSkipAllowed(p, cfg) : false;
    },
    ...(rt.wakeLockFailed ? { wakeLockFailed: rt.wakeLockFailed } : {}),
    reducedMotion,
    highContrast,
    audibleNow: () => (platform.audio.audibleNow() as number) - visualOffsetSec(),
    setBeatLine(on) {
      const s = settings.get();
      if (s.display.beatLine !== on) settings.set({ ...s, display: { ...s.display, beatLine: on } });
    },
    setTryOption(o) {
      const s = settings.get();
      settings.set({ ...s, practice: { ...s.practice, ...o } });
      session.setTryOptions(o);
    },
    hearTempo: () => session.hearTempo(),
    listenFirst: () => session.listenFirst(),
    hearKey: () => session.hearKey(),
    hearStartingPitch: () => session.playVoiceReference(),
    calibrationStatus,
    diagnostics,
    stopSounds,
    sounds,
  };

  // ---- results and tips ----------------------------------------------------------------------------
  const results: ResultsServices & ResultsSetupServices = {
    configs: cfg,
    unseenRanked: (instrumentId, level) => home.unseenRanked?.(instrumentId, level) ?? 1,
    scaleLevels: (id) => (scales ? scaleSetsFor(scales, id).map((s) => scaleSetLevel(scales, s)) : []),
    session: session.view,
    profile,
    settings,
    // 02 section 6.1 item 8: the every-10-attempts session summary opens from Next on results.
    sessionAttempts: () => sessionAttempts,
    triesAtPiece: async (excerptId) => {
      const rows = await repos.attempts.list({ excerptId });
      // A summary does not say why a try was void, so only the voids are read in full.
      const facts = await Promise.all(rows.map(async (r) => (r.endReason === 'void' ? ((await repos.attempts.byId(r.id)) ?? r) : r)));
      return countTries(facts);
    },
    diagnostics,
    onFinish() {
      rt.keepAwake.leavePractice();
    },
    actions: {
      next() {
        // `#/practice/tips` redirects now (decision 13), so results always prepares the next excerpt itself.
        prepareNext();
        return false;
      },
      tryAgain() {
        try {
          session.tryAgain();
        } catch {
          return false;
        }
        return false;
      },
      // "Next scale" (PLAN ruling 68): the next scale in the set, at the same tempo.
      nextScale() {
        // A kept scale follows the player (PLAN R91): once they have moved off the scale's difficulty (an accepted
        // offer to move up), the next try is the new difficulty's own, a harder scale or a piece.
        const cur = session.scale;
        const s = settings.get().practice;
        const set = cur && scales ? scaleSetOf(scales, s.instrumentId, cur.scaleId) : null;
        const own = (session.currentProfile ?? profile.get())?.instruments[s.instrumentId]?.level;
        if (cur?.kept && set && scales && own !== undefined && own !== scaleSetLevel(scales, set)) {
          prepareNext();
          return false;
        }
        session.nextScale().catch(() => undefined);
        return false;
      },
      moveUp: (id, to) => home.moveUp(id, to),
      stayAt(id) {
        changeProfile((p) => respondToLevelOffer(p, id, false, cfg).profile);
      },
      undoLevelUp(id, from) {
        changeProfile((p) => setInstrumentLevel(p, id, from, cfg));
        setPracticeLevel(id, from);
      },
      goToLevel(id, level) {
        changeProfile((p) => setInstrumentLevel(p, id, level, cfg));
        setPracticeLevel(id, level);
      },
    },
    renderReview: createReviewRenderer({
      configs: cfg,
      session: session.view,
      settings,
      loadNotation,
      spell: ghostPitch,
      // "Show what we heard": the try's stored trace, from its diagnostics file (as on the try detail in History).
      loadTrace: async (id) => {
        const out = await session.exportAttempt(id);
        return out?.file.tries.find((t) => t.attemptId === id) ?? out?.file.tries[0] ?? null;
      },
    }),
    listen: (o) => session.listen(o),
    hearBar: (from, to, o) => session.hearBar(from, to, o),
    // "Change setup" draws the setup sheet over results (05 section 3.1).
    countEligible: (instrumentId, level, meter) => countEligible(manifest, instrumentId, level, meter, cfg),
    hearTempo: (bpm, beatsPerBar) => session.hearTempo(bpm, beatsPerBar),
    playNote,
    stopSounds,
    sounds,
  };
  // `#/practice/tips` only redirects now (decision 13): the redirect needs the session alone.
  const tips: TipsServices = { session: session.view };

  // ---- history -------------------------------------------------------------------------------------
  // Attempt detail draws the marked score once `preparedFor` has resolved; the renderer reads the excerpt from here.
  const preparedCache = new Map<string, PreparedExcerpt | null>();
  const history: AttemptServices = {
    configs: cfg,
    repos,
    localDay: () => platform.localDay(),
    profile,
    loadAttributions,
    list: (q) => repos.attempts.list(q),
    playHeard: (id) => session.playHeard(id),
    diagnostics,
    preparedFor: async (record) => {
      const p = await session.preparedForRecord(record);
      preparedCache.set(record.id, p);
      return p;
    },
    renderReview: createReviewRenderer({
      configs: cfg,
      session: session.view,
      settings,
      loadNotation,
      spell: ghostPitch,
      preparedFor: (r) => preparedCache.get(r.id) ?? null,
    }),
    listen: (record, o) => session.listen({ ...o, record }),
    hearBar: (record, from, to, o) => session.hearBar(from, to, { ...o, record }),
    stopSounds,
    sounds,
  };

  // ---- settings (lazy: export and import validation stay out of the initial chunk) -------------------
  const settingsServices: SettingsServices & SettingsSoundServices & SettingsDiagnosticsServices = {
    configs: cfg,
    repos,
    kv,
    settings,
    profile: {
      get: profile.get,
      subscribe: profile.subscribe,
      set(next) {
        if (next) void saveProfile(next).catch(() => undefined);
      },
    },
    about: { appVersion: rt.versions.app, corpusVersion: manifest.corpusVersion, configVersion: cfg.configVersion, iosBeta: rt.iosBeta },
    localDay: () => platform.localDay(),
    async onDataReplaced() {
      const [s, p] = await Promise.all([repos.settings.get(), repos.profile.get()]);
      settings.replace(s);
      profile.replace(p);
      session.invalidateProfile();
      storageLost.set(false);
      await rt.acknowledgeStorageLoss();
      await Promise.all([refreshToday(), refreshCalibrations()]);
    },
    inputs: micPicker,
    ...(outputPicker ? { outputs: outputPicker } : {}),
    ...(rt.recordings ? { recordings: { count: async () => (await session.recordingCount()) ?? 0, clear: () => session.clearRecordings() } } : {}),
    ...(rt.storageUsed ? { storageUsed: rt.storageUsed } : {}),
    runPlacement() {
      const s = settings.get();
      changeProfile((p) => startPlacement(p, s.practice.instrumentId, cfg).profile);
    },
    ...(rt.rightsContact ? { rightsContact: rt.rightsContact } : {}),
    diagnostics,
    calibrationStatus,
    previewSound: (sound) => session.previewSound(sound),
    playClick: (sound) => session.playClick(sound),
    stopSounds,
    sounds,
  };
  // The export file records the app version (01 §11); export lives in this lazy chunk, so the version is set here.
  const LazySettings = lazy(() =>
    Promise.all([import('../screens/settings/index.ts'), import('../../store/export-import.ts')]).then(([m, io]) => {
      io.setExportAppVersion(rt.versions.app);
      return { default: m.createSettingsScreen(settingsServices) };
    }),
  );
  const SettingsRoute: ScreenComponent = (props: ScreenProps) => createElement(Suspense, { fallback: null }, createElement(LazySettings, props));

  // `import.meta.env.DEV` is a build-time constant, so a production build drops the replay chunk altogether.
  const LazyReplay = import.meta.env.DEV ? lazy(() => import('../dev/replay/index.ts').then((m) => ({ default: m.DevReplayScreen }))) : null;
  const DevReplayRoute: ScreenComponent = () => (LazyReplay ? createElement(Suspense, { fallback: null }, createElement(LazyReplay)) : null);

  const matchServices: MatchServices = {
    service: matchService,
    get instrument() {
      const inst = cfg.instrumentById[settings.get().practice.instrumentId] ?? cfg.instruments.instruments[0];
      if (!inst) throw new Error('no instruments configured');
      return inst;
    },
    cfg,
    micAllowed: () => platform.audio.permissionState().then((p) => p === 'granted'),
    requestMic,
    // The band follows the difficulty the player tries at: the chosen one, else their level on this instrument.
    level() {
      const s = settings.get().practice;
      if (typeof s.level === 'number') return s.level;
      return profile.get()?.instruments[s.instrumentId]?.level ?? 1;
    },
    display: () => ({ pitchSteadiness: settings.get().display.pitchSteadiness, showCents: settings.get().display.showCentsMs }),
    setPitchSteadiness(v) {
      const s = settings.get();
      settings.set({ ...s, display: { ...s.display, pitchSteadiness: v } });
    },
  };

  // Guitar chords (PLAN R87): the section and the page reader are lazy chunks; this only builds their services.
  const chartInstruments = new Map<string, ChartInstrument>();
  const chartInstrument = (): ChartInstrument => {
    const id = settings.get().practice.instrumentId;
    let c = chartInstruments.get(id);
    if (!c) {
      const inst = cfg.instrumentById[id];
      const w = inst?.writtenMinusSounding;
      // "Play the changes" is offered where the instrument has a written range to put the notes in (its tier C).
      const range = inst?.tiers['C'];
      c = { id, label: inst?.label ?? id, written: { diatonic: w?.diatonic ?? 0, chromatic: w?.chromatic ?? 0 }, guitar: inst?.family === 'guitar', ...(range && scales ? { drillRange: [range[0], range[1]] as const } : {}) };
      chartInstruments.set(id, c);
    }
    return c;
  };
  // Reharmonize hears a progression through the session's one sound player, so Stop, another sound, the Metronome and
  // the start of a try all end it, and a take refuses it.
  const progression: ProgressionSound = {
    play: (chords, bpm) => session.playChords(chords, bpm),
    stop: () => {
      if (session.sounds.getState().playing === 'chords') session.stopSounds();
    },
    prepare() {
      try {
        void platform.audio.prepareSound('piano').catch(() => undefined);
      } catch {
        // The additive voice plays instead.
      }
    },
    state: fromStore(
      session.sounds,
      (v): ProgressionState => ({ playing: v.playing === 'chords', index: v.playing === 'chords' && v.caption?.kind === 'chord' ? v.caption.index : null, failed: v.failed }),
    ),
  };
  const chordsServices: ChordsServices = {
    instrument: { get: chartInstrument, subscribe: (l) => settings.subscribe(l) },
    charts: createChartStore(kv, rt.chartPages ?? memoryPages()),
    loadReader: () => import('../screens/chords/reader.ts').then((m) => m.loadReaderPort()),
    // Playing a shape is output only (the same unlock as the sound controls); the microphone setting is put back after it.
    sound: { audio: platform.audio, listening: () => settings.get().practice.listening },
    // "Play the changes": a drill from the chart runs as a scale try (the caller then opens the try screen).
    startChanges: (ref, bpm) => startChangesTry(ref, bpm),
    changesBacking: createChangesBacking({ kv, outputMode: { get: () => settings.get().practice.outputMode, subscribe: (l) => settings.subscribe(l) } }),
    progression,
    videos: { kv, ...(rt.videoHost ? { loopbackPlayer: rt.videoHost } : {}) },
    newId: () => platform.idGen(),
    now: () => platform.clockWall(),
  };

  // ---- route table ---------------------------------------------------------------------------------
  const withProvider = <S>(Provider: ComponentType<{ value: S; children?: ReactNode }>, value: S, Screen: ScreenComponent): ScreenComponent =>
    function Bound(props: ScreenProps) {
      return createElement(Provider, { value }, createElement(Screen, props));
    };

  const overrides: ScreenOverrides = {
    ...homeScreenOverrides(home),
    ...practiceFlowScreenOverrides(flow),
    ...resultsScreenOverrides(results),
    ...tipsScreenOverrides(tips),
    ...progressScreenOverrides({ configs: cfg, profile, playNote, stopSounds, scaleLevels: (id) => (scales ? scaleSetsFor(scales, id).map((s) => scaleSetLevel(scales, s)) : []) }),
    ...historyScreenOverrides(history),
    ...matchScreenOverrides(matchServices),
    ...chordsScreenOverrides(chordsServices),
    ...creditsScreenOverrides({ configs: cfg, loadAttributions, ...(rt.rightsContact ? { rightsContact: rt.rightsContact } : {}) }),
    welcome: withProvider(OnboardingServicesProvider, onboarding, OnboardingScreen),
    calibrate: withProvider(CalibrationServicesProvider, calibration, CalibrationScreen),
    settings: SettingsRoute,
    // P20 dev replay (01 section 13.6): dev builds only, loaded on demand so it never reaches the production bundle.
    ...(rt.dev && LazyReplay ? { 'dev.replay': DevReplayRoute } : {}),
  };

  rt.pruneDebug();

  return {
    table: createRouteTable(overrides),
    settings,
    session,
    tuner: tunerServices,
    metronome: { controller: metronome },
    progress: { configs: cfg, profile },
    closeAudio,
    services: { home, onboarding, flow, results, tips, calibration, settings: settingsServices, history, match: matchServices },
    initialPath(current) {
      if (!settings.get().onboardingDone) return current === '/welcome' ? null : '/welcome';
      // A reload lands outside a take: the practice routes need a prepared excerpt.
      if (PRACTICE_PATHS.test(current) && session.state === 'idle') return '/';
      return null;
    },
    dispose() {
      unsubs.forEach((u) => u());
      matchService.stop();
      tunerEngine.stop();
      metronome.dispose();
      session.dispose();
    },
  };
}
