import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { PracticeSettings } from '../../../core/types.ts';
import { copy } from '../../../ui/copy/copy.ts';
import { instrumentName } from '../../../ui/copy/instrument-names.ts';
import { Banner } from '../../../ui/components/containers/index.ts';
import { Button } from '../../../ui/components/form/index.ts';
import { RankEmblem } from '../../../ui/components/domain/index.ts';
import type { PickerResult, PickerSoundView } from '../../../ui/components/picker/index.ts';
import { RangePicture } from '../../../ui/components/range/index.ts';
import { ModePill, XpLine, lineText, type RankedBlock } from '../../../ui/components/setup/index.ts';
import { splitAt } from '../../../ui/components/setup/text.ts';
import { Glyph } from '../../../ui/primitives/Glyph.tsx';
import { openOverlayCount } from '../../../ui/primitives/index.ts';
import { useNavigate } from '../../router.tsx';
import type { ScreenProps } from '../../route-types.ts';
import { START_BUTTON_ID } from '../Placeholder.tsx';
import { deniedStepsKey } from '../states/mic.ts';
import { applySetupChange, effectiveLevel, localSuggestions, maxLevel, normalize, scalesStatement, setupModel, type FallbackNote, type SetupContext } from '../setup/model.ts';
import { SETUP_ROWS, SetupForm, moreSummary, rowValueText, useFallbackNotes, type SetupRowId } from '../setup/SetupForm.tsx';
import { SetupInstrumentPicker, SetupSheet, rangeDataFor } from '../setup/SetupSheet.tsx';
import { BANNER_PRIORITY, type HomeBanner, type HomeServices, type LastTry } from './services.ts';
import { ScalesChooser } from '../scales/index.ts';
import { scaleRange, scaleRefOf, scaleSetFor, scaleSetLevel, scaleSetsFor } from '../../../session/index.ts';
import { liveStreakDays, rankProgress, streakAtRisk } from './today.ts';
import { KeepScore, TimingStatus } from './KeepScore.tsx';
import './home.css';

const Services = createContext<HomeServices | null>(null);

export const HomeServicesProvider = Services.Provider;

function useServices(): HomeServices {
  const s = useContext(Services);
  if (!s) throw new Error('Home needs HomeServicesProvider');
  return s;
}

function useReadable<T>(r: { get(): T; subscribe(l: () => void): () => void }): T {
  return useSyncExternalStore(r.subscribe, r.get, r.get);
}

const NONE = { get: () => null, subscribe: () => () => {} };
function useOptionalReadable<T>(r: { get(): T; subscribe(l: () => void): () => void } | undefined): T | null {
  const src = r ?? (NONE as unknown as { get(): T | null; subscribe(l: () => void): () => void });
  return useSyncExternalStore(src.subscribe, src.get, src.get);
}

/** The two-column layout from the lg breakpoint (05 section 5.2). Without `matchMedia` (tests), the wide layout. */
export const WIDE_QUERY = '(min-width: 64em)';
function useWide(): boolean {
  const subscribe = useCallback((l: () => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
    const mq = window.matchMedia(WIDE_QUERY);
    mq.addEventListener?.('change', l);
    return () => mq.removeEventListener?.('change', l);
  }, []);
  const get = (): boolean => (typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? true : window.matchMedia(WIDE_QUERY).matches);
  return useSyncExternalStore(subscribe, get, () => true);
}

function useSessionView(s: HomeServices): { state: string; corpusError: boolean; suggestions: Partial<PracticeSettings>[] | null } {
  const store = s.session;
  const state = useSyncExternalStore(
    (l) => (store ? store.subscribe(l) : () => {}),
    () => store?.getState().state ?? 'idle',
    () => 'idle',
  );
  const corpusError = useSyncExternalStore(
    (l) => (store ? store.subscribe(l) : () => {}),
    () => store?.getState().error?.code === 'corpus-load',
    () => false,
  );
  const suggestions = useSyncExternalStore(
    (l) => (store ? store.subscribe(l) : () => {}),
    () => store?.getState().emptyPoolSuggestions ?? null,
    () => null,
  );
  return { state, corpusError, suggestions };
}

/** The catalogue's list separator in "Streak 6 days · 9 takes · 214 XP today" (each part is a non-breaking unit). */
const SEPARATOR = '\u00B7';

const EMPTY_REASON_ID = 'home-empty-reason';

const ROW_LABEL = { difficulty: 'row.level', key: 'row.key', time: 'row.time', tempo: 'row.tempo', length: 'row.length' } as const;

// ---- Notices -------------------------------------------------------------------------------------------------

type Notice = Exclude<HomeBanner, { kind: 'calibrate' }> | { kind: 'mic-denied' };

/**
 * Notices in priority order (05 section 8.6): storage loss, microphone off (or blocked), offer. There is no
 * calibration banner (round 2, 01-ux section 4) and no audio-delay banner (round 3, R80): the status pill says them.
 */
function pickNotice(list: readonly HomeBanner[], micDenied: boolean): Notice | null {
  for (const kind of BANNER_PRIORITY) {
    if (kind === 'calibrate') continue;
    if (kind === 'mic-off' && micDenied) return { kind: 'mic-denied' };
    const b = list.find((x) => x.kind === kind);
    if (b && b.kind !== 'calibrate') return b;
  }
  return micDenied ? { kind: 'mic-denied' } : null;
}

/** The browser's own steps to unblock the microphone (05 section 8.6 permission state); Chromium's when unknown. */
function deniedSteps(services: HomeServices): string {
  const browser = services.micBrowser ?? 'chrome';
  return copy(deniedStepsKey(browser));
}

function NoticeRow({ services, notice }: { services: HomeServices; notice: Notice }) {
  const navigate = useNavigate();
  const dismiss = (): void => {
    if (notice.kind !== 'mic-denied') services.dismissBanner(notice.kind);
  };
  switch (notice.kind) {
    case 'storage-loss':
      return <Banner tone="danger" text={copy('banner.storageLoss')} action={{ label: copy('action.importBackup'), onClick: () => navigate('/settings/data') }} />;
    case 'mic-off':
      return <Banner tone="caution" text={copy('banner.micOff')} action={{ label: copy('action.checkMicrophone'), onClick: () => navigate('/calibrate') }} />;
    case 'mic-denied':
      return <Banner tone="caution" text={`${copy('permission.denied.title')} ${deniedSteps(services)}`} />;
    case 'level-up':
      return (
        <Banner
          tone="info"
          text={copy('level.offer', { level: notice.from, next: notice.to })}
          action={{ label: copy('action.moveUp'), onClick: () => services.moveUp(notice.instrumentId, notice.to) }}
          dismissible
          onDismiss={dismiss}
        />
      );
  }
}

// ---- Today and rank --------------------------------------------------------------------------------------------

/** "Streak 6 days · 9 takes · 214 XP today": each part is a non-breaking unit; the line wraps between parts. */
function TodayLine({ services, className }: { services: HomeServices; className: string }) {
  const profile = useReadable(services.profile);
  const stats = useReadable(services.today);
  const day = services.localDay();
  const days = liveStreakDays(profile, day);
  const risk = streakAtRisk(profile, day, stats);
  const text = copy('home.today', { days, takes: stats.tries ?? stats.takes, xp: stats.xp });
  const parts = text.split(` ${SEPARATOR} `);
  return (
    <div className={className} role="group" aria-label={copy('common.today')}>
      <p className="home-today-line" data-testid="today-line">
        {/* A <p> may not carry aria-label: the plain sentence is read, the drawn parts are not. */}
        <span className="ui-visually-hidden">{text}</span>
        <Glyph id="flame" size={16} className="home-today-icon" />
        {parts.map((p, i) => (
          <span key={i} className="home-today-part" aria-hidden="true">
            {i > 0 ? <span className="home-today-dot">{SEPARATOR}</span> : null}
            <span className="home-nb">{p}</span>
          </span>
        ))}
      </p>
      {risk ? <p className="home-today-risk">{copy('streak.atRisk', risk)}</p> : null}
    </div>
  );
}

/**
 * "Novice · 12% to Apprentice" with a small progress ring, in the header beside the Today line (round 2, 01-ux
 * section 6). The difficulty gate, while unmet, is in the ring's name and tooltip.
 */
function RankLine({ services }: { services: HomeServices }) {
  const profile = useReadable(services.profile);
  const rank = rankProgress(services.configs, profile);
  const percent = Math.round(rank.fraction * 100);
  const reached = Math.max(0, ...Object.values(profile?.instruments ?? {}).map((i) => i?.level ?? 0));
  const gate = rank.next && reached < rank.next.minLevel ? copy('rank.bar.needsLevel', { level: rank.next.minLevel }) : null;
  const line = rank.next ? copy('home.rankLine', { rank: rank.name, percent, nextRank: rank.next.name }) : copy('rank.header', { n: rank.rank, total: rank.total });
  const cut = line.indexOf(' · ');
  const name = gate ? `${line}. ${gate}` : line;
  return (
    <div className="home-rank" data-testid="rank-line" title={gate ?? undefined}>
      <span
        className="home-rank-ring"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={name}
        style={{ ['--home-rank-p' as string]: `${percent}%` }}
      >
        <RankEmblem rank={rank.rank} state="current" size={24} />
      </span>
      <p className="home-rank-text">
        {rank.next && cut > 0 ? (
          <>
            <b>{line.slice(0, cut)}</b>
            <span className="home-muted">{line.slice(cut)}</span>
          </>
        ) : (
          <b>{line}</b>
        )}
        {gate ? <span className="ui-visually-hidden">{` ${gate}`}</span> : null}
      </p>
    </div>
  );
}

/** "Last try: B 84, Melody in F major · All tries" (round 2, 01-ux section 5.3); phones drop the title. */
function LastTryLine({ last, short, onAll }: { last: LastTry; short: boolean; onAll: () => void }) {
  let lead: ReactNode;
  if (last.grade === null || last.score === null) {
    lead = copy('home.lastTry.notGraded', { title: last.title });
  } else {
    const key = short ? 'home.lastTry.short' : 'home.lastTry';
    const [before, after] = splitAt(key, { score: last.score, title: last.title }, 'grade');
    lead = (
      <>
        {before}
        <b className="home-last-grade">{last.grade}</b>
        {after}
      </>
    );
  }
  return (
    <p className="home-last" data-testid="last-try">
      <Glyph id="history" size={16} className="home-last-icon" />
      <span className="home-last-text">{lead}</span>
      <span className="home-today-dot" aria-hidden="true">
        {SEPARATOR}
      </span>
      <button type="button" className="su-link home-last-all" onClick={onAll}>
        {copy('home.allTries')}
      </button>
    </p>
  );
}

/** "Match a note": the warm-up row (round 2, 01-ux section 3.2). Desktop: a card row with a line; phone: one line. */
function MatchRow({ phone, voice, onOpen }: { phone: boolean; voice: boolean; onOpen: () => void }) {
  return (
    <button type="button" className={phone ? 'home-match home-match-phone' : 'home-match'} data-testid="match-entry" onClick={onOpen}>
      <span className="home-match-badge" aria-hidden="true">
        <Glyph id="tuning-fork" size={20} />
      </span>
      <span className="home-match-text">
        <span className="home-match-title">{copy('match.entry')}</span>
        {phone ? null : <span className="home-match-body">{copy(voice ? 'home.matchEntry.body' : 'home.matchEntry.body.instrument')}</span>}
      </span>
      <Glyph id="chevron-right" size={20} className="home-match-chevron" />
    </button>
  );
}

/**
 * "Scales" (PLAN ruling 68): the entry under "Match a note", for an instrument with scales. Desktop: a card row with
 * a line; phone: one line. It opens the scale chooser.
 */
function ScalesRow({ phone, voice, onOpen }: { phone: boolean; voice: boolean; onOpen: () => void }) {
  return (
    <button type="button" className={phone ? 'home-match home-match-phone home-scales' : 'home-match home-scales'} data-testid="scales-entry" aria-haspopup="dialog" onClick={onOpen}>
      <span className="home-match-badge" aria-hidden="true">
        <Glyph id="key-chord" size={20} />
      </span>
      <span className="home-match-text">
        <span className="home-match-title">{copy(voice ? 'scales.entry' : 'scales.entry.instrument')}</span>
        {phone ? null : <span className="home-match-body">{copy('scales.entry.body')}</span>}
      </span>
      <Glyph id="chevron-right" size={20} className="home-match-chevron" />
    </button>
  );
}

// ---- Empty and error cards -------------------------------------------------------------------------------------

function suggestionLabel(s: Partial<PracticeSettings>): string {
  if (s.meter === 'random') return copy('home.selector.setTimeRandom');
  if (s.mode === 'practice') return copy('home.selector.practiseSeen');
  if (typeof s.level === 'number') return copy('action.goToLevel', { level: s.level });
  return copy('action.tryAgain');
}

function StateCard({
  icon,
  title,
  titleId,
  body,
  children,
  testId,
}: {
  icon: 'note' | 'alert-triangle';
  title: string;
  titleId?: string;
  body?: string;
  children?: ReactNode;
  testId: string;
}) {
  return (
    <div className="home-state" data-testid={testId} role={testId === 'corpus-error' ? 'alert' : undefined}>
      <span className="home-state-icon" aria-hidden="true">
        <Glyph id={icon} size={20} />
      </span>
      <div className="home-state-body">
        <p id={titleId} className="home-state-title">
          {title}
        </p>
        {body ? <p className="home-state-text">{body}</p> : null}
        {children}
      </div>
    </div>
  );
}

/**
 * "Instrument  Tenor voice  Change" (R89): a label, its value and the action, one line, like the setup rows. The
 * button reads "Change" and is named "Change instrument".
 */
function InstrumentRow({ name, onChange }: { name: string; onChange: () => void }) {
  return (
    <div className="home-inst-row" data-testid="instrument-row">
      <p className="home-inst-label">{copy('row.instrument')}</p>
      <p className="home-inst-value" data-testid="instrument-name">
        {name}
      </p>
      <Button size="compact" variant="secondary" label={copy('home.instrument.change')} aria-label={copy('setup.changeInstrument')} onClick={onChange} />
    </div>
  );
}

/** Whether "More options" was left open: kept while the app runs, so leaving Home and coming back does not close it. */
let moreOptionsOpen = false;

// ---- Screen ----------------------------------------------------------------------------------------------------

/** Space belongs to a focused control (a button, a field, a radio) before it starts a take. */
const isControl = (t: EventTarget | null): boolean =>
  t instanceof Element &&
  t.closest('button, a, input, select, textarea, [contenteditable], [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"], [role="spinbutton"], [role="option"], [role="dialog"]') !== null;

/** "Warm up": Match a note and Sing a scale, under one label, named the same on both sizes (01-ux-review problem 12). */
function WarmUps({ phone, voice, scales, onMatch, onScales }: { phone: boolean; voice: boolean; scales: boolean; onMatch: () => void; onScales: () => void }) {
  return (
    <section className={scales && !phone ? 'home-warmups home-warmups-pair' : 'home-warmups'} aria-labelledby={phone ? 'home-warmup-phone' : 'home-warmup'}>
      <h2 id={phone ? 'home-warmup-phone' : 'home-warmup'} className="home-warmup-title">
        {copy('home.warmup')}
      </h2>
      <MatchRow phone={phone} voice={voice} onOpen={onMatch} />
      {scales ? <ScalesRow phone={phone} voice={voice} onOpen={onScales} /> : null}
    </section>
  );
}

/**
 * Home: see and change the setup, know whether the try will count, start (05 sections 5 and 8.6; round 3 §4, §5).
 * The mode shown is the mode delivered (R79): Ranked shows only when the shared check says the try can be ranked.
 */
export function HomeScreen(_props: ScreenProps) {
  const services = useServices();
  const navigate = useNavigate();
  const wide = useWide();
  const settings = useReadable(services.settings);
  const profile = useReadable(services.profile);
  const banners = useReadable(services.banners);
  const availability = useOptionalReadable(services.rankedAvailability);
  const calStatus = useOptionalReadable(services.calibrationStatus);
  const lastTry = useOptionalReadable(services.lastTry);
  const pickerSound = services.pickerSound;
  const rangeSound = useOptionalReadable(pickerSound?.state);
  // "Play my range" inside the instrument picker: the same session sound as the card's button.
  const pickerView = useMemo<PickerSoundView | undefined>(
    () =>
      pickerSound
        ? {
            play: (id, midis) => pickerSound.play(id, midis),
            stop: () => pickerSound.stop(),
            prepare: (id) => pickerSound.prepare(id),
            playing: rangeSound?.playing ?? null,
            index: rangeSound?.index ?? null,
            failed: rangeSound?.failed ?? false,
          }
        : undefined,
    [pickerSound, rangeSound],
  );
  const view = useSessionView(services);
  const fallback = useFallbackNotes();
  const [stalePool, setStalePool] = useState<Partial<PracticeSettings>[] | null>(null);
  const [sheetRow, setSheetRow] = useState<SetupRowId | null>(null);
  const [picking, setPicking] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [scalesOpen, setScalesOpen] = useState(false);
  const [scaleBpm, setScaleBpm] = useState<number | null>(null);
  const [moreOpen, setMoreOpen] = useState(moreOptionsOpen);
  const toggleMore = (): void => {
    moreOptionsOpen = !moreOpen;
    setMoreOpen(!moreOpen);
  };
  const chipRefs = useRef<Partial<Record<SetupRowId, HTMLButtonElement | null>>>({});
  const lastRow = useRef<SetupRowId | null>(null);

  // The difficulties that are scales for an instrument (PLAN R91): those it has a scale set at. None when Home cannot
  // start a scale.
  const scalesConfig = services.scales && services.startScale ? services.scales : null;
  const ctx = useMemo<SetupContext>(
    () => ({
      cfg: services.configs,
      eligible: services.countEligible,
      showBeta: settings.practicePrefs.showBeta,
      playerLevel: (id) => profile?.instruments[id]?.level ?? (typeof settings.practice.level === 'number' && id === settings.practice.instrumentId ? settings.practice.level : 1),
      scaleLevels: (id) => (scalesConfig ? scaleSetsFor(scalesConfig, id).map((s) => scaleSetLevel(scalesConfig, s)) : []),
    }),
    [services, scalesConfig, settings.practicePrefs.showBeta, settings.practice.level, settings.practice.instrumentId, profile],
  );

  // Last settings are kept, but re-filtered against the current config and music (instrument removed, level empty).
  const practice = useMemo(() => normalize(settings.practice, ctx), [settings.practice, ctx]);
  useEffect(() => {
    if (practice !== settings.practice && JSON.stringify(practice) !== JSON.stringify(settings.practice)) {
      services.settings.set({ ...settings, practice });
    }
  }, [practice, settings, services.settings]);

  // Leaving Practice stops any sound it started.
  const stopSounds = services.stopSounds;
  useEffect(
    () => () => {
      stopSounds?.();
      pickerSound?.stop();
    },
    [stopSounds, pickerSound],
  );

  const save = (next: PracticeSettings, notes: FallbackNote[] = []): void => {
    // The session's suggestions were for the settings before this change.
    setStalePool(view.suggestions);
    fallback.push(notes);
    services.settings.set({ ...services.settings.get(), practice: next });
  };
  const apply = (patch: Partial<PracticeSettings>): void => {
    const { next, notes } = applySetupChange(practice, patch, ctx);
    save(next, notes);
  };

  const block: RankedBlock | null = availability && !availability.available ? availability.block : null;
  // Until the check answers, nothing says Ranked (R79): the screen shows Practice.
  const checking = availability !== null && !availability.available && availability.block === null;
  const mode = block || checking ? 'practice' : practice.mode;
  // The settings the screen shows and starts: Ranked is at the player's difficulty, Practice at the chosen one (R76).
  const shown = useMemo(() => (mode === practice.mode ? practice : normalize({ ...practice, mode }, ctx)), [mode, practice, ctx]);

  const inst = services.configs.instrumentById[practice.instrumentId];
  const level = effectiveLevel(shown, ctx);
  // Difficulties 1 and 2 are scales (R89, R91): an instrument with a scale set at the difficulty starts a scale, with
  // no piece options. `scaleSet` is that set; `warmUpSet` is every scale of the instrument, for the Warm up chooser.
  const scaleSet = scalesConfig ? scaleSetFor(scalesConfig, practice.instrumentId, level) : null;
  const scaleMaterial = scaleSet !== null;
  const warmUpSet = useMemo(() => {
    const sets = scalesConfig ? scaleSetsFor(scalesConfig, practice.instrumentId) : [];
    return sets[0] ? { ...sets[0], scales: sets.flatMap((s) => s.scales) } : null;
  }, [scalesConfig, practice.instrumentId]);
  const model = useMemo(() => setupModel(shown, ctx), [shown, ctx]);
  const yourLevel = ctx.playerLevel(practice.instrumentId);
  const top = maxLevel(services.configs);
  // R77: every piece at the player's difficulty has been read; offer the next one early.
  const exhausted = !scaleMaterial && mode === 'ranked' && yourLevel < top && services.unseenRanked !== undefined && services.unseenRanked(practice.instrumentId, yourLevel) === 0;
  // At a scales difficulty the range the player is told is the scales' own: the lowest and highest written note of the
  // set Start runs (PLAN R91), not the band pieces would be drawn from.
  const scaleExtent = useMemo((): [number, number] | undefined => {
    if (!scaleSet || !scalesConfig) return undefined;
    const spans = scaleSet.scales.map((def) => scaleRange(scaleRefOf(scalesConfig, def)));
    return spans.length > 0 ? [Math.min(...spans.map((r) => r[0])), Math.max(...spans.map((r) => r[1]))] : undefined;
  }, [scaleSet, scalesConfig]);
  const range = useMemo(() => (inst ? rangeDataFor(services.configs, inst, level, scaleExtent) : null), [services.configs, inst, level, scaleExtent]);

  const sessionPool = view.suggestions && view.suggestions.length > 0 && view.suggestions !== stalePool ? view.suggestions : null;
  const suggestions = sessionPool ?? localSuggestions(shown, ctx);
  const empty = !scaleMaterial && suggestions.length > 0;
  const loading = view.state === 'loading';

  const start = (): void => {
    if (empty || loading) return;
    services.settings.set({ ...services.settings.get(), practice });
    if (scaleMaterial && scaleSet) {
      // Difficulty 1 or 2: the next scale of the set, at its own tempo; "Keep my score" decides whether it counts (R90).
      const scaleId = services.scaleToday?.(practice.instrumentId, level) ?? scaleSet.scales[0]?.id;
      if (scaleId) {
        services.startScale?.(scaleId, null, mode === 'ranked');
        navigate('/practice/scan');
        return;
      }
    }
    if (services.onStart?.(shown) === true) return;
    navigate('/practice/scan');
  };

  // Space starts on desktop, as the keycap on Start says (06 mockup); never from a control or an open sheet.
  useEffect(() => {
    if (!wide) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== ' ' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (isControl(e.target) || openOverlayCount() > 0) return;
      e.preventDefault();
      start();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const hearNote = services.playNote ? (midi: number): void => void services.playNote?.(midi).catch(() => undefined) : undefined;
  const hearTempo = services.hearTempo
    ? (bpm: number, beats: number): void => void services.hearTempo?.(bpm, beats).catch(() => undefined)
    : undefined;

  const calibrate = (): void => navigate('/calibrate?from=home');
  // "Find my difficulty" (R75): placement's pieces are ranked, so the link shows only when Ranked is available.
  const findLevel =
    services.startPlacement && availability?.available === true
      ? (): void => {
          services.startPlacement?.();
          navigate('/practice/scan');
        }
      : undefined;
  const exhaustedOffer = exhausted ? (
    <div className="home-exhausted" data-testid="exhausted-offer">
      <p className="su-hint su-hint-strong">{copy('setup.difficulty.exhausted', { level: yourLevel, next: yourLevel + 1 })}</p>
      <Button size="compact" variant="secondary" label={copy('action.goToLevel', { level: yourLevel + 1 })} onClick={() => services.moveUp(practice.instrumentId, yourLevel + 1)} />
    </div>
  ) : null;
  const openMatch = (): void => (services.openMatch ? services.openMatch() : navigate('/match'));
  const allTries = (): void => navigate('/progress/history');
  // Scales (PLAN ruling 68): only for an instrument whose set is in config/scales.json.
  const chooseScale = (scaleId: string, bpm: number | null): void => {
    setScalesOpen(false);
    services.settings.set({ ...services.settings.get(), practice });
    services.startScale?.(scaleId, bpm);
    navigate('/practice/scan');
  };
  const scalesChooser =
    warmUpSet && scalesConfig ? (
      <ScalesChooser
        open={scalesOpen}
        config={scalesConfig}
        set={warmUpSet}
        wide={wide}
        bpm={scaleBpm}
        onBpmChange={setScaleBpm}
        onChoose={chooseScale}
        onClose={() => setScalesOpen(false)}
      />
    ) : null;

  const fix = (b: RankedBlock): void => {
    if (b === 'calibration' || b === 'delay') {
      calibrate();
      return;
    }
    const on = services.turnOnMic?.();
    if (!on) {
      navigate('/calibrate');
      return;
    }
    void on.then((r) => setMicDenied(!r.ok)).catch(() => setMicDenied(true));
  };

  const pickInstrument = (r: PickerResult): void => {
    setPicking(false);
    if (r.showLessTested !== settings.practicePrefs.showBeta) {
      const cur = services.settings.get();
      services.settings.set({ ...cur, practicePrefs: { ...cur.practicePrefs, showBeta: r.showLessTested } });
    }
    if (r.instrumentId !== practice.instrumentId) apply({ instrumentId: r.instrumentId });
  };

  const openRow = (row: SetupRowId): void => {
    lastRow.current = row;
    setSheetRow(row);
  };

  const notice = pickNotice(banners, micDenied);
  const name = inst ? instrumentName(inst) : practice.instrumentId;
  const voice = inst?.family === 'voice';

  // "Play my range": the four notes of the picture, low to high, at concert pitch, in the instrument's sound.
  const playing = rangeSound?.playing === practice.instrumentId;
  const soundingSlot = playing ? (rangeSound?.index ?? null) : null;
  const playRange = (): void => {
    if (!pickerSound || !range) return;
    if (playing) {
      pickerSound.stop();
      return;
    }
    const c = range.model.concert;
    void pickerSound.play(practice.instrumentId, [c.full[0], c.served[0], c.served[1], c.full[1]]).catch(() => undefined);
  };

  const emptyCard = empty ? (
    <StateCard
      testId="empty-pool"
      titleId={EMPTY_REASON_ID}
      icon="note"
      title={copy('setup.empty.title')}
      body={copy('home.selector.noUnseen', {
        level,
        meter: practice.meter === 'random' ? copy('setup.time.anyChip') : practice.meter,
        instrument: name,
      })}
    >
      <div className="home-state-actions">
        {suggestions.map((s) => (
          <Button
            key={JSON.stringify(s)}
            size="compact"
            variant={s.mode === 'practice' ? 'quiet' : 'secondary'}
            label={suggestionLabel(s)}
            onClick={() => apply(s)}
          />
        ))}
      </div>
    </StateCard>
  ) : null;
  const errorCard = view.corpusError && !loading ? (
    <StateCard testId="corpus-error" icon="alert-triangle" title={copy('error.corpus')}>
      <div className="home-state-actions">
        <Button size="compact" variant="secondary" label={copy('action.tryAgain')} onClick={start} />
      </div>
    </StateCard>
  ) : null;

  const startButton = (
    <Button
      id={START_BUTTON_ID}
      label={loading ? copy('home.loadingMusic') : copy('action.start')}
      variant="primary"
      size="hero"
      loading={loading}
      disabled={empty}
      aria-describedby={empty ? EMPTY_REASON_ID : undefined}
      onClick={start}
      className="home-start"
      {...(wide ? { kbd: copy('shortcuts.spaceKey') } : {})}
    />
  );
  // "Keep my score" replaces the Practice and Ranked choice (R90): ticked is ranked. The timing status sits beside it, and
  // is the one Calibrate control on the screen.
  const timing = calStatus ? <TimingStatus status={calStatus} onCalibrate={calibrate} onSettings={() => navigate('/settings/audio')} /> : null;
  const keepScore = <KeepScore checked={mode === 'ranked'} block={block} onChange={(on) => apply({ mode: on ? 'ranked' : 'practice' })} onTurnOnMic={() => fix('mic')} timing={timing} stale={calStatus?.state === 'stale'} />;
  const statement = scaleMaterial ? scalesStatement(shown, ctx) : undefined;
  // "Skip scales" (PLAN R91, the owner: "goes straight to the next difficulty"): shown on a scales rung, it moves to
  // the next difficulty at once, with no penalty and nothing to confirm. It raises the player's own difficulty when
  // that is not already higher; the difficulty control moves back down.
  const skipScales = (): void => {
    const to = level + 1;
    if (yourLevel < to) services.moveUp(practice.instrumentId, to);
    else apply({ level: to });
  };
  const skip =
    scaleMaterial && level < top ? (
      <div className="home-skip">
        <Button size="compact" variant="quiet" label={copy('home.scales.skip')} onClick={skipScales} data-testid="skip-scales" />
      </div>
    ) : null;
  // The mode pill beside Start (R79): what Start delivers, in the same look as the cover, the try and results.
  const xpLine = (
    <div className="home-go-mode">
      {empty || scaleMaterial ? <span /> : <XpLine line={model.xp.line} none={model.xp.none} />}
      <ModePill mode={mode} />
    </div>
  );
  const lastLine = lastTry ? <LastTryLine last={lastTry} short={!wide} onAll={allTries} /> : null;

  /** A phone summary chip: label and value, opening the setup sheet at its row. */
  const chip = (row: SetupRowId): ReactNode => {
    const label = copy(ROW_LABEL[row]);
    const value = rowValueText(row, shown, ctx);
    return (
      <button
        key={row}
        ref={(el) => {
          chipRefs.current[row] = el;
        }}
        type="button"
        className="home-chip"
        data-chip={row}
        aria-haspopup="dialog"
        aria-label={copy('setup.chip.a11y', { row: label, value })}
        onClick={() => openRow(row)}
      >
        {/* The space keeps the visible text "Difficulty 1" inside the accessible name (axe label-content-name-mismatch). */}
        <span className="home-chip-label">{label}</span>{' '}
        <span className="home-chip-line">
          <span className="home-chip-value">{value}</span>
          <Glyph id="chevron-down" size={16} className="home-chip-chevron" />
        </span>
      </button>
    );
  };

  if (wide) {
    return (
      <section className="home home-wide" data-testid="screen-home" data-route-id="home">
        <div className="home-head">
          <h1 className="home-title">{copy('nav.home')}</h1>
          <div className="home-head-status">
            <TodayLine services={services} className="home-today home-today-inline" />
            <span className="home-head-rule" aria-hidden="true" />
            <RankLine services={services} />
          </div>
        </div>
        {notice ? <NoticeRow key={notice.kind} services={services} notice={notice} /> : null}
        <div className="home-grid">
          <section className="home-card home-inst" aria-label={copy('row.instrument')}>
            {inst ? <InstrumentRow name={name} onChange={() => setPicking(true)} /> : null}
            {range ? (
              <div className="home-range">
                <div className="home-range-head">
                  <h3 className="home-range-title">{copy('home.rangeTitle')}</h3>
                  {pickerSound ? (
                    <Button
                      size="compact"
                      variant="tonal"
                      icon={playing ? 'stop' : 'play'}
                      label={copy(playing ? 'picker.play.stop' : 'picker.play.range')}
                      onClick={playRange}
                      onPointerEnter={() => pickerSound.prepare(practice.instrumentId)}
                      onFocus={() => pickerSound.prepare(practice.instrumentId)}
                      data-testid="play-range"
                    />
                  ) : hearNote ? (
                    <p className="home-range-hint">{copy('home.rangeHint')}</p>
                  ) : null}
                </div>
                <RangePicture data={range} instrumentName={name} onHearNote={hearNote} soundingSlot={soundingSlot} />
              </div>
            ) : null}
            <WarmUps phone={false} voice={voice} scales={warmUpSet !== null} onMatch={openMatch} onScales={() => setScalesOpen(true)} />
          </section>
          <section className="home-card home-setup" aria-label={copy('action.changeSetup')}>
            <SetupForm
              layout="form"
              value={shown}
              ctx={ctx}
              onChange={(next, notes) => save({ ...next, mode: practice.mode }, notes)}
              notes={fallback.notes}
              onNoteExpire={fallback.expire}
              onHearTempo={hearTempo}
              onFindLevel={findLevel}
              placementCount={services.configs.progression.placement.excerpts}
              difficultyExtra={
                exhaustedOffer || skip ? (
                  <>
                    {exhaustedOffer}
                    {skip}
                  </>
                ) : null
              }
              top={<div className="setup-slot">{keepScore}</div>}
              statement={statement}
              more={scaleMaterial ? undefined : { open: moreOpen, onToggle: toggleMore }}
            />
            <div className="home-setup-foot setup" data-testid="setup-foot">
              {errorCard}
              {emptyCard}
              {xpLine}
              {startButton}
              {lastLine}
            </div>
          </section>
        </div>
        <SetupInstrumentPicker open={picking} value={practice} ctx={ctx} onDone={pickInstrument} onCancel={() => setPicking(false)} onHearNote={hearNote} sound={pickerView} />
        {scalesChooser}
      </section>
    );
  }

  return (
    <section className="home home-narrow" data-testid="screen-home" data-route-id="home">
      <div className="home-head home-head-narrow">
        <h1 className="home-title">{copy('nav.home')}</h1>
        <TodayLine services={services} className="home-today home-today-strip" />
      </div>
      {notice ? <NoticeRow key={notice.kind} services={services} notice={notice} /> : null}
      <div className="home-mode">{keepScore}</div>
      {exhaustedOffer}
      <section className="home-card home-summary" aria-label={copy('action.changeSetup')}>
        {inst ? <InstrumentRow name={name} onChange={() => setPicking(true)} /> : null}
        {inst && range ? (
          <p className="home-summary-range">
            <RangePicture data={range} instrumentName={name} size="bar" barWidth={64} />
            <span>{lineText(range.model.servedLine)}</span>
          </p>
        ) : null}
        <div className="home-chips home-chips-main">
          {chip('difficulty')}
          {skip}
        </div>
        {scaleMaterial ? (
          <p className="home-statement" data-testid="scales-statement">
            {statement}
          </p>
        ) : (
          <>
            <button type="button" className="setup-more" aria-expanded={moreOpen} aria-controls="home-more-chips" data-testid="more-options" onClick={toggleMore}>
              <span className="setup-more-label">{copy('home.more.label')}</span>
              {moreOpen ? null : <span className="setup-more-summary">{moreSummary(shown, ctx)}</span>}
              <Glyph id="chevron-down" size={16} className={moreOpen ? 'setup-more-chevron setup-more-chevron-open' : 'setup-more-chevron'} />
            </button>
            <div id="home-more-chips" className="home-chips home-chips-more" hidden={!moreOpen}>
              {SETUP_ROWS.filter((r) => r !== 'difficulty').map(chip)}
            </div>
          </>
        )}
      </section>
      {errorCard}
      {emptyCard}
      <div className="home-go">
        {xpLine}
        {startButton}
        {lastLine}
      </div>
      <WarmUps phone voice={voice} scales={warmUpSet !== null} onMatch={openMatch} onScales={() => setScalesOpen(true)} />
      {scalesChooser}
      <SetupSheet
        open={sheetRow !== null}
        row={sheetRow}
        value={shown}
        ctx={ctx}
        onChange={(next, notes) => save({ ...next, mode: practice.mode }, notes)}
        onClose={() => setSheetRow(null)}
        notes={fallback.notes}
        onNoteExpire={fallback.expire}
        onHearNote={hearNote}
        onHearTempo={hearTempo}
        onShowLessTested={(on) => {
          const cur = services.settings.get();
          services.settings.set({ ...cur, practicePrefs: { ...cur.practicePrefs, showBeta: on } });
        }}
        returnFocus={() => (lastRow.current ? (chipRefs.current[lastRow.current] ?? null) : null)}
        statement={statement}
      />
      <SetupInstrumentPicker open={picking} value={practice} ctx={ctx} onDone={pickInstrument} onCancel={() => setPicking(false)} onHearNote={hearNote} sound={pickerView} />
    </section>
  );
}
