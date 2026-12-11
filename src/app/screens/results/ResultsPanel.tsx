/**
 * The results page (05 section 8.11, 06 section 6.15, designer's notes 8 to 10 and 17): header with the grade, the
 * badge, XP and rank line, the reason and (desktop) the actions; the score card; "One thing to try"; "How it went";
 * the difficulty offer and (phones) the actions at the page end, with a bar pinned to the bottom once the header has
 * scrolled away.
 */
import { calibrationOutOfDate } from './model.ts';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AttemptRecord, Configs, PlayerProfile, ProgressEvent, Tip } from '../../../core/types.ts';
import { copy } from '../../../ui/copy/copy.ts';
import { Button } from '../../../ui/components/form/index.ts';
import { BeatUnitText, GradeBadge, StarRow } from '../../../ui/components/domain/index.ts';
import { ModePill } from '../../../ui/components/setup/index.ts';
import { DiagnosticsButton, SureLine, diagnosticsPrompt, sureFacts, sureLevelOf } from '../../../ui/components/diagnostics/index.ts';
import { Glyph } from '../../../ui/primitives/index.ts';
import { recheckShiftApplies } from '../../compose/calibration-status.ts';
import { reachedBarOne } from '../../compose/tries.ts';
import type { DiagnosticsServices } from '../states/services.ts';
import { ClippingBanner, RecheckShiftBanner, RejudgedBanner, voidCopy } from '../states/index.ts';
import {
  clippingBanner,
  componentRows,
  countParts,
  diagnosticLines,
  focusComponent,
  headerState,
  levelCards,
  rejudgedBanner,
  personalBest,
  rankLine,
  rejudgedCount,
  xpView,
  type CountKind,
  type HearSpan,
  type HeaderState,
  type LevelCard,
} from './model.ts';
import { legendFor } from './marks.ts';
import { visibleRejudges } from './rejudge.ts';
import { TipsSection } from './TipsSection.tsx';
import { text } from './text.ts';
import './results.css';

/** Everything the page can ask for. All optional: a missing handler hides its control. */
export interface ResultsHandlers {
  onNext?: () => void;
  onTryAgain?: () => void;
  /** "Change setup": the setup sheet over results. */
  onChangeSetup?: () => void;
  onMoveUp?: (instrumentId: string, to: number) => void;
  onStayAt?: (instrumentId: string, level: number) => void;
  onUndoLevelUp?: (instrumentId: string, from: number) => void;
  onGoToLevel?: (instrumentId: string, level: number) => void;
  onRecalibrate?: () => void;
  onCheckMicrophone?: () => void;
  /** "Calibrate timing" beside the not-calibrated reason. Defaults to `onRecalibrate`. */
  onCalibrateNow?: () => void;
  /** A count in the counts line was pressed: the slip stepper restricts to that verdict (D8b). */
  onSelectVerdict?: (kind: CountKind) => void;
  /** The "re-judged after the take" button was pressed (D8b). */
  onShowRejudged?: () => void;
  /** "Hear bar n" in "One thing to try". */
  onHearBars?: (span: HearSpan) => void;
  /** The "Show a tip after each take" switch in "One thing to try". */
  onShowTipsChange?: (on: boolean) => void;
}

export interface ResultsPanelProps extends ResultsHandlers {
  record: AttemptRecord;
  configs: Configs;
  profile?: PlayerProfile | undefined;
  progress?: readonly ProgressEvent[];
  tips?: readonly Tip[];
  /** The score card's content: the review with its toolbar. */
  review?: ReactNode;
  /** The review heading's second line: the piece or scale name and the tempo. */
  reviewSubtitle?: string | undefined;
  /** Desktop: actions in the header. Phones: at the page end, plus the pinned bar (default true). */
  wide?: boolean;
  /** "Show a tip after each take" (default on). Off: no "One thing to try". */
  showTips?: boolean;
  /** "Show cents and milliseconds in review": the drift in milliseconds too. */
  showNumbers?: boolean;
  /** Offer recalibration (a recheck marked the calibration stale, R31). */
  recalibrate?: boolean;
  /** Tries stored for the piece (includes this one): "2 tries at this piece · See all tries". */
  triesAtPiece?: ((excerptId: string) => Promise<number>) | undefined;
  /** "See all tries": History filtered to this piece. */
  onSeeTries?: () => void;
  /** The sure line's diagnostics button; without it the button is left out. */
  diagnostics?: DiagnosticsServices | undefined;
  /** The credit line (or its source-sheet button) at the page end. */
  credit?: ReactNode;
  /**
   * Every piece at the player's difficulty has been read (round 3, R77): the move-up offer shows whatever the level
   * window says. Absent: not exhausted.
   */
  exhausted?: { instrumentId: string; from: number; to: number } | null;
  /** Level cards already answered. */
  dismissedCards?: ReadonlySet<string>;
  onDismissCard?: (card: LevelCard) => void;
  children?: ReactNode;
}

export const cardId = (c: LevelCard): string => `${c.kind}:${c.instrumentId}`;

/** Copy that the catalogue may not hold yet: shown once the key exists, never as a literal here. */
function LevelCards({ cards, h, dismissed, dismiss }: { cards: LevelCard[]; h: ResultsHandlers; dismissed: ReadonlySet<string>; dismiss: (c: LevelCard) => void }) {
  const open = cards.filter((c) => !dismissed.has(cardId(c)));
  if (open.length === 0) return null;
  return (
    <div className="res-offers">
      {open.map((c) => (
        <section key={cardId(c)} className="res-level-card" data-testid={`level-${c.kind}`}>
          <p className="res-level-text">{c.text}</p>
          <div className="res-level-actions">
            {c.kind === 'offer' ? (
              <>
                <Button label={text('action.goToLevel', { level: c.to })} variant="primary" size="compact" onClick={() => { h.onMoveUp?.(c.instrumentId, c.to); dismiss(c); }} />
                <Button label={text('action.stayAt', { level: c.from })} size="compact" onClick={() => { h.onStayAt?.(c.instrumentId, c.from); dismiss(c); }} />
              </>
            ) : null}
            {c.kind === 'auto' ? (
              <Button label={text('action.undo')} size="compact" onClick={() => { h.onUndoLevelUp?.(c.instrumentId, c.from); dismiss(c); }} />
            ) : null}
            {c.kind === 'down' ? (
              <>
                <Button label={text('action.goToLevel', { level: c.lower })} variant="primary" size="compact" onClick={() => { h.onGoToLevel?.(c.instrumentId, c.lower); dismiss(c); }} />
                <Button label={text('action.stayAt', { level: c.level })} size="compact" onClick={() => { h.onStayAt?.(c.instrumentId, c.level); dismiss(c); }} />
              </>
            ) : null}
          </div>
        </section>
      ))}
    </div>
  );
}

function Counts({ record, h }: { record: AttemptRecord; h: ResultsHandlers }) {
  const s = record.score;
  if (!s) return null;
  const parts = countParts(s, record.judgments);
  const rejudged = rejudgedCount(record);
  const select = h.onSelectVerdict;
  return (
    <p className="res-counts" data-testid="res-counts">
      {parts.map((p) => (
        <span key={p.kind} className="res-count-part">
          {select && p.kind !== 'total' ? (
            <button type="button" className="res-count-button" data-count={p.kind} onClick={() => select(p.kind)}>
              {p.label}
            </button>
          ) : (
            <span data-count={p.kind}>{p.label}</span>
          )}
        </span>
      ))}
      {rejudged > 0 ? (
        <span className="res-count-part">
          <button type="button" className="res-count-button" data-count="rejudged" onClick={() => h.onShowRejudged?.()}>
            {text('results.rejudged', { n: rejudged })}
          </button>
        </span>
      ) : null}
    </p>
  );
}

/** "How sure we are" and, under it, the diagnostics button (01-ux 15). */
function Sure({ record, configs, diagnostics }: { record: AttemptRecord; configs: Configs; diagnostics: DiagnosticsServices | undefined }) {
  const facts = sureFacts(record);
  const level = sureLevelOf(facts, configs.grading.ui.sure);
  return (
    <div className="res-sure" data-testid="res-sure">
      <SureLine level={level} n={facts.changed} steady={facts.steady} total={facts.total} />
      {diagnostics ? (
        <div className="res-diag">
          <p className="res-diag-prompt">{diagnosticsPrompt(diagnostics)}</p>
          <DiagnosticsButton services={diagnostics} tryId={record.id} className="res-diag-button" />
        </div>
      ) : null}
    </div>
  );
}

/**
 * What the marks on the review's score mean: only marks the score draws, each as it is drawn there (a right note is the
 * green dot under it, not a check), then a few words about the faint notes. One quiet line where it fits.
 */
function MarksLegend({ record }: { record: AttemptRecord }) {
  const { entries, ghosts } = useMemo(() => legendFor(record), [record]);
  if (entries.length === 0) return null;
  return (
    <div className="res-legend" data-testid="res-legend">
      <ul className="res-legend-list" aria-label={text('review.legend.label')}>
        {entries.map((l) => (
          <li key={l.id} className="res-legend-item" data-glyph={l.id}>
            <Glyph id={l.id} size={14} />
            <span>{text(l.label)}</span>
          </li>
        ))}
      </ul>
      {ghosts ? <p className="res-legend-ghost">{text('review.legend.ghost')}</p> : null}
    </div>
  );
}

/** "How it went": Notes, In tune, Rhythm as bars with numbers; the weakest hatched and named; drift in words; counts. */
function HowItWent({ record, configs, showNumbers, h, diagnostics }: { record: AttemptRecord; configs: Configs; showNumbers: boolean; h: ResultsHandlers; diagnostics: DiagnosticsServices | undefined }) {
  const s = record.score;
  if (!s) return null;
  const rows = componentRows(record, configs.instrumentById[record.instrumentId]);
  const focus = focusComponent(s);
  const focusRow = rows.find((r) => r.id === focus);
  const lines = diagnosticLines(s, showNumbers);
  return (
    <section className="res-card res-how" data-testid="res-components" aria-labelledby="res-how-title">
      <h2 className="res-how-title" id="res-how-title">
        {copy('results.components.title')}
      </h2>
      <div className="res-comps">
        {rows.map((r) => (
          <div key={r.id} className="res-comp" data-component={r.id} data-weakest={r.id === focus ? 'true' : undefined}>
            <span className="res-comp-label" id={`res-comp-${r.id}`}>
              {r.label}
            </span>
            {r.value === null ? (
              <span className="res-comp-none">{r.unavailableText ?? text('component.inTune.notEnough')}</span>
            ) : (
              <>
                <span className="res-comp-bar" role="meter" aria-labelledby={`res-comp-${r.id}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r.value)}>
                  <span className="res-comp-fill" style={{ inlineSize: `${Math.min(100, Math.max(0, r.value))}%` }} />
                </span>
                <span className="res-comp-value">{Math.round(r.value)}</span>
              </>
            )}
          </div>
        ))}
      </div>
      {focusRow || lines.length ? (
        <p className="res-how-line" data-testid="res-diagnostics">
          {focusRow ? <strong className="res-how-focus">{text('component.focus', { component: focusRow.label })}</strong> : null}
          {lines.map((l) => (
            <span key={l} className="res-how-diag">
              {` ${l}${l.endsWith('.') ? '' : '.'}`}
            </span>
          ))}
        </p>
      ) : null}
      <Counts record={record} h={h} />
      <Sure record={record} configs={configs} diagnostics={diagnostics} />
    </section>
  );
}

/** The line under the grade: "2 tries at this piece · See all tries" (the other tries), or "See all tries" alone. */
function TriesLine({ record, triesAtPiece, onSee }: { record: AttemptRecord; triesAtPiece: ResultsPanelProps['triesAtPiece']; onSee: (() => void) | undefined }) {
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setTotal(null);
    triesAtPiece?.(record.excerptId).then(
      (n) => live && setTotal(n),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [triesAtPiece, record.excerptId, record.id]);
  if (!onSee) return null;
  const others = total === null ? 0 : Math.max(0, total - (reachedBarOne(record) ? 1 : 0));
  return (
    <p className="res-tries" data-testid="res-tries">
      <Glyph id="history" size={16} />
      {others > 0 ? (
        <>
          <button type="button" className="res-tries-link" onClick={onSee}>
            {text(record.kind === 'scale' ? 'results.tries.atScale' : 'results.tries.atPiece', { n: others })}
          </button>
          <span aria-hidden="true">{'\u00b7'}</span>
        </>
      ) : null}
      <button type="button" className="res-tries-link" onClick={onSee}>
        {text('results.tries.all')}
      </button>
    </p>
  );
}

/** After a "Play the changes" drill the way on is back to the chart. */
const isChanges = (record: AttemptRecord): boolean => record.scale?.changes !== undefined;

function NextButton({ onClick, testId, scale = false, chart = false }: { onClick: () => void; testId?: string; scale?: boolean; chart?: boolean }) {
  return (
    <button type="button" className="ui-button ui-button-primary ui-button-default res-next" onClick={onClick} data-autofocus="" {...(testId ? { 'data-testid': testId } : {})}>
      <span>{text(chart ? 'action.backToChart' : scale ? 'action.nextScale' : 'action.nextExcerpt')}</span>
      <Glyph id="arrow-right" size={16} />
    </button>
  );
}

function Actions({ state, record, h, where, barHasNext = false }: { state: HeaderState; record: AttemptRecord; h: ResultsHandlers; where: 'head' | 'end'; barHasNext?: boolean }) {
  const cls = `res-actions res-actions-${where}`;
  if (state.kind === 'void' && record.voidReason) {
    const handlers = {
      'try-again': { label: text('action.tryAgain'), fn: h.onTryAgain },
      'check-microphone': { label: text('action.checkMicrophone'), fn: h.onCheckMicrophone },
      recalibrate: { label: text('action.recalibrate'), fn: h.onRecalibrate },
    } as const;
    const list = voidCopy(record.voidReason).actions.filter((a) => handlers[a].fn);
    if (list.length === 0) return null;
    return (
      <div className={cls} data-testid={`res-actions-${where}`}>
        {list.map((a, i) => (
          <Button key={a} label={handlers[a].label} variant={i === 0 ? 'primary' : 'secondary'} onClick={handlers[a].fn} {...(i === 0 ? { 'data-autofocus': '' } : {})} />
        ))}
      </div>
    );
  }
  if (!h.onNext && !h.onTryAgain && !h.onChangeSetup) return null;
  const scale = record.kind === 'scale';
  return (
    <div className={cls} data-testid={`res-actions-${where}`}>
      {h.onNext && !barHasNext ? <NextButton onClick={h.onNext} scale={scale} chart={isChanges(record)} /> : null}
      {h.onTryAgain && scale ? <Button label={text(isChanges(record) ? 'action.sameDrillAgain' : record.score?.ranked === true ? 'action.sameScaleAgainPractice' : 'action.sameScaleAgain')} onClick={h.onTryAgain} /> : null}
      {h.onTryAgain && !scale ? (
        <span className="res-try-again">
          <Button label={text('action.tryAgainPractice')} onClick={h.onTryAgain} />
        </span>
      ) : null}
      {h.onChangeSetup ? <Button label={text('action.changeSetup')} variant="quiet" onClick={h.onChangeSetup} /> : null}
    </div>
  );
}

export function ResultsPanel(props: ResultsPanelProps) {
  const { configs, profile, progress = [], tips = [], wide = true, showTips = true, showNumbers = false, recalibrate = false } = props;
  const record = useMemo(() => visibleRejudges(props.record), [props.record]);
  const [localDismissed, setLocalDismissed] = useState<ReadonlySet<string>>(new Set());
  const dismissed = props.dismissedCards ?? localDismissed;
  const dismiss = (c: LevelCard): void => {
    props.onDismissCard?.(c);
    setLocalDismissed((prev) => new Set(prev).add(cardId(c)));
  };

  const s = record.score;
  const state = headerState(record, configs);
  const graded = s !== null && record.listening && state.kind !== 'void';
  const dataState = state.kind === 'void' ? 'void' : graded ? 'graded' : 'not-graded';
  // A scale try earns nothing and moves nothing: one plain line says so, in place of XP and rank (PLAN ruling 68).
  // Except a kept score at difficulty 1 (R90): it is ranked, so it reads like any ranked try.
  const isScale = record.kind === 'scale';
  const scale = isScale && record.score?.ranked !== true;
  const xp = xpView(record, configs, profile);
  const xpText = scale ? text(isChanges(record) ? 'results.drill.practice' : 'results.scale.practice') : graded ? xp.headline : null;
  const rank = profile && !scale ? rankLine(configs, profile) : null;
  const best = graded ? personalBest(progress, record.instrumentId) : null;
  const cards = levelCards(progress, record.instrumentId, configs);
  const ex = props.exhausted;
  if (ex && !scale && !cards.some((c) => c.kind === 'offer' || c.kind === 'auto')) {
    cards.unshift({ kind: 'offer', instrumentId: ex.instrumentId, from: ex.from, to: ex.to, text: text('setup.difficulty.exhausted', { level: ex.from, next: ex.to }) });
  }
  const rejudged = rejudgedBanner(record, configs);
  const calibrateNow = props.onCalibrateNow ?? props.onRecalibrate;
  // Only a try with no measured calibration says so; a measured one says nothing (01-ux 5).
  const measured = record.calibration.method === 'loopback' || record.calibration.method === 'play-along';
  const timingNote = !measured || state.kind === 'not-calibrated';
  const pinned = !wide && state.kind !== 'void' && Boolean(props.onNext || props.onTryAgain);
  const gradeName = s ? text('a11y.grade.heading', { grade: s.grade, score: s.score, stars: s.stars }) : '';

  // The pinned bar covers the foot of the page, so the page leaves exactly its height (and the safe area) under the last line.
  const pageRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = pageRef.current;
    const bar = barRef.current;
    if (!page) return;
    if (!bar) {
      page.style.removeProperty('--res-pinned-h');
      return;
    }
    const sync = (): void => {
      const h = bar.getBoundingClientRect().height;
      if (h > 0) page.style.setProperty('--res-pinned-h', `${h}px`);
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [pinned]);

  const left = graded && s ? (
    <section className="res-grade" aria-label={gradeName}>
      <span className="res-grade-letter" aria-hidden="true">
        {s.grade}
      </span>
      <div className="res-grade-side" aria-hidden="true">
        <p className="res-grade-score">
          <span className="res-grade-number">{Math.round(s.score)}</span>
          <span className="res-grade-of">{copy('results.outOf')}</span>
        </p>
        <StarRow stars={s.stars} shine={s.shine} size="results" />
        <p className="res-grade-line">{text(`grade.${s.grade}`)}</p>
      </div>
    </section>
  ) : state.kind === 'void' ? (
    <h1 className="res-notgraded-title" data-testid="res-void-title">
      {text('results.badge.notGraded')}
    </h1>
  ) : (
    <h1 className="res-notgraded-title" data-testid="not-graded">
      {text('results.notGraded')}
    </h1>
  );

  // A scale try's reasons (practice, not calibrated) are about XP and ranking, which a scale never has: its one line
  // says so instead, and the score card keeps the timing note (PLAN ruling 68).
  // Except a scale the player started with "Score kept" that did not stay kept: that one always says why, in the same
  // words as a piece, with what fixes it (round 4). A scale started as practice never promised a score, so it stays quiet.
  const keptThatLapsed = scale && s !== null && !s.rankedReasons.includes('practice-mode');
  const checkMicrophone = state.kind === 'practice-reason' && s !== null && s.rankedReasons.includes('measurement') ? props.onCheckMicrophone : undefined;
  const reasonLine = state.reason && (!scale || state.kind === 'void' || keptThatLapsed) ? (
    <p className="res-reason" data-testid={state.kind === 'void' && record.voidReason ? `void-${record.voidReason}` : 'res-reason'}>
      <span>{keptThatLapsed ? `${text('results.scale.notKept')} ${state.reason}` : state.reason}</span>
      {state.calibrateNow && calibrateNow ? <Button label={text(calibrationOutOfDate(record) ? 'action.recalibrate' : 'action.calibrate')} variant="quiet" size="compact" onClick={calibrateNow} /> : null}
      {checkMicrophone ? <Button label={text('action.checkMicrophone')} variant="quiet" size="compact" onClick={checkMicrophone} /> : null}
    </p>
  ) : null;
  // "Calibration out of date" under the score names its fix, unless the header already offers it (a scale try never
  // shows the header's line unless it lapsed from a kept score) (round 4).
  const headerOffersCalibration = reasonLine !== null && state.calibrateNow && Boolean(calibrateNow);
  const timingAction = timingNote && graded && calibrationOutOfDate(record) && !headerOffersCalibration && calibrateNow ? (
    <Button label={text('action.recalibrate')} variant="quiet" size="compact" onClick={calibrateNow} />
  ) : null;

  // The mode pill under the score (round 3, R79): the same look as Home, the cover and the try strip.
  const modePill = state.badge === 'ranked' || state.badge === 'practice' ? <ModePill mode={state.badge} testId="results-mode" /> : null;
  const offers = <LevelCards cards={cards} h={props} dismissed={dismissed} dismiss={dismiss} />;

  return (
    <div className="res-page" ref={pageRef} data-testid="results-panel" data-state={dataState} data-header={state.kind} data-layout={wide ? 'wide' : 'narrow'}>
      <header className="res-head">
        <div className="res-head-left">
          {left}
          {graded && modePill ? <div className="res-mode">{modePill}</div> : null}
          {best ? (
            <p className="res-ribbon" data-testid="res-ribbon">
              <Glyph id="check-circle" size={16} />
              <span>{best}</span>
            </p>
          ) : null}
        </div>
        <div className="res-head-right">
          {state.badge || xpText || rank ? (
            <div className="res-xp-line" data-testid="res-xp">
              {modePill && !graded ? modePill : state.badge && !modePill ? <GradeBadge kind={state.badge} /> : null}
              {xpText ? (
                <span className="res-xp" {...(scale ? { 'data-testid': 'res-scale-practice' } : {})}>
                  {xpText}
                </span>
              ) : null}
              {rank ? (
                <>
                  <span className="res-rank-line" data-testid="res-rank">
                    {rank.text}
                  </span>
                  <span className="res-rank-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rank.fraction * 100)} aria-label={rank.text}>
                    <span className="res-rank-fill" style={{ inlineSize: `${Math.round(rank.fraction * 100)}%` }} />
                  </span>
                </>
              ) : null}
            </div>
          ) : null}
          {reasonLine}
          {wide ? (
            <>
              {offers}
              <Actions state={state} record={record} h={props} where="head" />
            </>
          ) : null}
        </div>
      </header>

      {clippingBanner(record, configs) ? <ClippingBanner /> : null}
      {rejudged ? <RejudgedBanner cause={rejudged} /> : null}
      {(recheckShiftApplies(record.calibration) || (recalibrate && measured)) && props.onRecalibrate ? <RecheckShiftBanner onRecalibrate={props.onRecalibrate} /> : null}

      <TriesLine record={record} triesAtPiece={props.triesAtPiece} onSee={props.onSeeTries} />

      {props.review || state.clean ? (
        <section className="res-card res-score" data-testid="res-score" data-clean={state.clean ? 'true' : undefined} {...(state.clean ? { 'aria-label': text('results.myTake') } : { 'aria-labelledby': 'res-review-title' })}>
          {/* A try that was not graded has nothing to review: its clean score keeps no heading. */}
          {state.clean ? null : (
            <header className="res-review-head" data-testid="res-review-head">
              <h2 className="res-review-title" id="res-review-title">
                {text('review.title')}
              </h2>
              {props.reviewSubtitle ? (
                <p className="res-review-sub" data-testid="res-review-sub">
                  <BeatUnitText text={props.reviewSubtitle} />
                </p>
              ) : null}
              <p className="res-review-explain">{text('review.explain')}</p>
            </header>
          )}
          {props.review ?? <p className="res-clean-line">{text('results.void.cleanScore')}</p>}
          {!state.clean && props.review ? <MarksLegend record={record} /> : null}
          {timingNote && graded ? (
            <p className="res-timing-note">
              <span>{text(calibrationOutOfDate(record) ? 'badge.timingStale' : 'badge.timingOffset')}</span>
              {timingAction}
            </p>
          ) : null}
        </section>
      ) : null}

      {graded ? (
        <div className="res-cols">
          {showTips ? <TipsSection configs={configs} tips={tips} onHear={props.onHearBars} onShowTipsChange={props.onShowTipsChange} /> : null}
          <HowItWent record={record} configs={configs} showNumbers={showNumbers} h={props} diagnostics={props.diagnostics} />
        </div>
      ) : null}

      {wide ? null : (
        <div className="res-end">
          {offers}
          <Actions state={state} record={record} h={props} where="end" barHasNext={pinned} />
        </div>
      )}

      {props.credit ? <div className="res-credit-line">{props.credit}</div> : null}
      {props.children}

      {pinned ? (
        <div className="res-pinned" ref={barRef} data-testid="res-pinned">
          {props.onNext ? <NextButton onClick={props.onNext} scale={isScale} chart={isChanges(record)} /> : null}
          {props.onTryAgain ? <Button label={text(isChanges(record) ? 'action.sameDrillAgain' : isScale ? (scale ? 'action.sameScaleAgain' : 'action.sameScaleAgainPractice') : 'action.tryAgainPractice')} onClick={props.onTryAgain} /> : null}
        </div>
      ) : null}
    </div>
  );
}
