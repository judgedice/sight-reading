import './calibration.css';
import { useCallback, useEffect, useId, useReducer, useRef, useState, type ReactNode } from 'react';
import { Banner, Card } from '../../../ui/components/containers/index.ts';
import { Button, Select } from '../../../ui/components/form/index.ts';
import { Glyph } from '../../../ui/primitives/index.ts';
import { MicPicker, useInputPicker } from '../../input-picker.tsx';
import { text, type TextKey } from '../states/text.ts';
import {
  calReducer,
  calibrationIsMandatoryPath,
  diagnosticsWithResult,
  initialCalState,
  isIos,
  methodFor,
  offsetTick,
  passProgress,
  warningsFor,
  type CalState,
  type CalWarning,
  type DotState,
} from './flow.ts';
import type { AudioPrefs, CalibrationServices, CalPlan, SelfTestItemId, SelfTestOutcome } from './services.ts';
import type { OutputMode } from '../../../core/types.ts';

export type CalibrationResult = 'calibrated' | 'estimate' | 'skipped';

/** A footer button the setup wizard draws (round 3): the card hands its actions out instead of drawing them. */
export interface CalFooterAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  testId?: string;
  describedBy?: string;
}

export interface CalFooter {
  primary: CalFooterAction | null;
  skip: CalFooterAction | null;
  /** What skipping costs, beside Skip. */
  note: string | null;
}

export interface CalibrationCardProps {
  services: CalibrationServices;
  /** Called when the player leaves the card: calibrated (with the measured delay, ms), using an estimate, or skipping. */
  onDone(result: CalibrationResult, ms?: number | null): void;
  /** Shows a Skip control (onboarding, settings). Ignored where calibration is the mandatory path (R16, iOS without reported latency). */
  allowSkip?: boolean;
  /**
   * `wizard` (round 3, the setup's Timing stage; presentation only, `flow.ts` keeps its states): the two plain rows
   * (where sound comes out and where it comes in), one line and one bar while it measures, one result line with the
   * numbers, the recovery panels with their "Shown because" lead, and the audio check and export under "Details for
   * support". Start, Next and Skip go to `renderFooter`.
   */
  variant?: 'card' | 'wizard';
  /** The wizard's footer, drawn from the card's actions. */
  renderFooter?: (f: CalFooter) => ReactNode;
}

/**
 * The warnings to show for a run (round 3, R80): the measured number first, a cause only on positive evidence, nothing
 * when the delay is within the limit. Bluetooth (caution) replaces the neutral delay line (info) when both apply; a
 * Bluetooth route with a fair delay gets no warning. AirPods and filtering keep their caution lines.
 */
export function shownWarnings(warnings: readonly CalWarning[]): { id: CalWarning; tone: 'info' | 'caution' }[] {
  const out: { id: CalWarning; tone: 'info' | 'caution' }[] = [];
  if (warnings.includes('delay')) out.push(warnings.includes('bluetooth') ? { id: 'bluetooth', tone: 'caution' } : { id: 'delay', tone: 'info' });
  for (const w of warnings) if (w === 'airpods' || w === 'aec') out.push({ id: w, tone: 'caution' });
  return out;
}

/** The "locked while we measure" line, named by the output and microphone selects while they are disabled. */
const LOCKED_ID = 'cal-devices-locked';

const OUTPUT_OPTIONS: readonly { value: OutputMode; key: TextKey }[] = [
  { value: 'speakers', key: 'output.speakers' },
  { value: 'wired', key: 'output.wiredHeadphones' },
  { value: 'bluetooth', key: 'output.bluetooth' },
];

const WARNING_KEY: Record<CalWarning, TextKey> = {
  bluetooth: 'calibrate.warn.bluetooth',
  delay: 'calibrate.warn.delay',
  airpods: 'calibrate.warn.airpods',
  aec: 'calibrate.warn.aec',
};

/** Plain names for the audio-check rows, and what a failure means (owner feedback: words a musician uses). */
export const CHECK_LABEL: Record<SelfTestItemId, { name: TextKey; fail: TextKey }> = {
  clicks: { name: 'calibrate.check.clicksHeard', fail: 'calibrate.check.clicksHeard.fail' },
  'clock-rate': { name: 'calibrate.check.clockRate', fail: 'calibrate.check.clockRate.fail' },
  processing: { name: 'calibrate.check.micProcessingOff', fail: 'calibrate.check.micProcessingOff.fail' },
  'frame-rate': { name: 'calibrate.check.screenRefresh', fail: 'calibrate.check.screenRefresh.fail' },
};

const CHECK_STATUS = { pass: 'calibrate.selfTest.pass', fail: 'calibrate.selfTest.fail', skipped: 'calibrate.selfTest.notRun' } as const;

const SKIP_REASON: Record<string, TextKey> = {
  headphones: 'calibrate.check.notRun.headphones',
  'no-probe': 'calibrate.check.notRun.noProbe',
  unmeasured: 'calibrate.check.notRun.unmeasured',
};

const LOOPBACK_FAIL: Record<string, TextKey> = {
  'too-few-clicks': 'calibrate.fail.loopback.few',
  spread: 'calibrate.fail.loopback.spread',
  'rtl-range': 'calibrate.fail.loopback.range',
};

function dotLabel(state: CalState, i: number, total: number, d: DotState): string {
  const vars = { n: i + 1, total };
  if (d === 'heard' || d === 'missed') {
    const off = state.offsets[i] ?? null;
    if (off === null) return text('calibrate.dot.noNote', vars);
    const delta = off - (state.rtlMs ?? 0);
    return text(delta < 0 ? 'calibrate.dot.offsetEarly' : 'calibrate.dot.offsetLate', { ...vars, ms: Math.abs(Math.round(delta)) });
  }
  return text(d === 'sounding' ? 'calibrate.dot.playing' : 'calibrate.dot.pending', vars);
}

/**
 * Play along: one mark per click (06 section 6.14). A mark lights brass, with one pulse, at the moment its click is
 * audible, then settles to heard (filled, with how early or late the note was) or missed (ring with a stroke). Under
 * reduced motion it only fills. The speakers' burst has no marks: it is one line and one bar.
 */
function Dots({ state, total }: { state: CalState; total: number }) {
  const rtl = state.rtlMs ?? 0;
  return (
    <ol className="cal-dots" data-kind="play-along" data-testid="cal-dots">
      {Array.from({ length: total }, (_, i) => {
        const d: DotState = state.dots[i] ?? 'pending';
        const off = state.offsets[i] ?? null;
        const tick = off === null ? null : offsetTick(off - rtl);
        return (
          <li key={i} className="cal-dot-cell">
            <span className="cal-dot" role="img" aria-label={dotLabel(state, i, total, d)} data-state={d} />
            {tick !== null ? <span className="cal-tick" aria-hidden="true" data-side={tick < 0 ? 'early' : 'late'} style={{ ['--cal-tick' as string]: String(tick) }} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Notes heard: live from the marks while running, then the run's final count. */
function found(state: CalState): number {
  const running = state.step === 'loopback-running' || state.step === 'playalong-running';
  return !running && state.clicksFound !== null ? state.clicksFound : state.dots.filter((d) => d === 'heard').length;
}

function Count({ state, total }: { state: CalState; total: number }) {
  const progress = text('calibrate.progress', { found: found(state), total });
  const foundText = String(found(state));
  return (
    <p className="cal-count">
      {progress.startsWith(foundText) ? (
        <>
          <b>{foundText}</b>
          {progress.slice(foundText.length)}
        </>
      ) : (
        progress
      )}
    </p>
  );
}

/**
 * The audio check made from the measurement (it plays nothing): plain names, a line for each failure, a reason for
 * each skip. Under "Details for support", never on the way to the result.
 */
function Checks({ checks }: { checks: SelfTestOutcome }) {
  return (
    <div className="cal-check-block" data-testid="cal-checks">
      <h2 className="cal-subtitle">{text('calibrate.selfTest.title')}</h2>
      <ul className="cal-checks">
        {checks.items.map((i) => {
          const why = i.status === 'fail' ? text(CHECK_LABEL[i.id].fail) : i.status === 'skipped' ? text(SKIP_REASON[i.reason ?? ''] ?? 'calibrate.check.notRun.other') : null;
          return (
            <li key={i.id} className="cal-check" data-status={i.status}>
              <span className="cal-check-head">
                <span className="cal-check-name">{text(CHECK_LABEL[i.id].name)}</span>
                <span className="cal-check-status">{text(CHECK_STATUS[i.status])}</span>
              </span>
              {why ? <span className="cal-check-why">{why}</span> : null}
            </li>
          );
        })}
      </ul>
      <p className="cal-check-summary">{text(checks.passed ? 'calibrate.selfTest.summaryPass' : 'calibrate.selfTest.summaryFail')}</p>
    </div>
  );
}

/**
 * The measurement as one thing (PLAN R95): one line and one bar that fills from the first click of the burst to the
 * last. When the burst repeats the bar starts again and the line stays. Stay quiet is said once, for the speakers' clicks.
 */
function OnePass({ progress, kind }: { progress: number; kind: 'loopback' | 'play-along' }) {
  const pct = Math.round(progress * 100);
  return (
    <div className="cal-pass" data-testid="cal-pass">
      <p className="cal-pass-line">{text(kind === 'loopback' ? 'onboarding.timing.measuring' : 'onboarding.timing.measuringPlayAlong')}</p>
      <span className="cal-pass-bar" role="progressbar" aria-label={text('onboarding.timing.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span className="cal-pass-fill" style={{ inlineSize: `${pct}%` }} />
      </span>
    </div>
  );
}

/**
 * Calibration card (04 section 5.9; PLAN R95): the two plain rows (sound out, sound in), then one measuring burst on
 * speakers (one line, one bar; play-along on headphones), then one result. Nothing else sounds and there is no list of
 * steps. One card for onboarding, Settings > Sound, Learn, banners and results prompts.
 */
export function CalibrationCard({ services, onDone, allowSkip = false, variant = 'card', renderFooter }: CalibrationCardProps) {
  const wizard = variant === 'wizard';
  const titleId = useId();
  const [state, dispatch] = useReducer(calReducer, undefined, initialCalState);
  const [prefs, setPrefsState] = useState<AudioPrefs>(() => services.prefs());
  const mic = useInputPicker(services.inputs);
  const alive = useRef(true);
  const cardRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, [services]);
  // The bar stays in view while it fills: on a small window it sits below the first screen's text (and the setup's footer).
  const measuring = state.step === 'loopback-running' || state.step === 'playalong-running';
  useEffect(() => {
    if (!measuring) return;
    cardRef.current?.querySelector<HTMLElement>('.cal-pass')?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
  }, [measuring]);

  const caps = services.capabilities;
  const mandatory = calibrationIsMandatoryPath(caps);
  const method = methodFor(prefs.outputMode);
  const running = state.step === 'loopback-running' || state.step === 'playalong-running';
  const kind: 'loopback' | 'play-along' = state.method ?? (state.step.startsWith('playalong') ? 'play-along' : method);
  // Idle, the plan for the chosen output; after Start, the plan of the run on screen (play along may follow a loopback failure).
  const plan: CalPlan = state.plan ?? services.plan(kind === 'play-along' && method === 'loopback' ? 'wired' : prefs.outputMode);

  const changePrefs = (p: Partial<AudioPrefs>): void => {
    setPrefsState((cur) => ({ ...cur, ...p }));
    void services.setPrefs(p);
    dispatch({ type: 'reset' });
  };

  const run = useCallback(
    (k: 'loopback' | 'play-along') => {
      // The unlock must start inside this click's call stack (05 W1); the rest is async.
      const unlocked = services.unlock();
      const runPlan = services.plan(k === 'loopback' ? 'speakers' : prefs.outputMode === 'speakers' ? 'wired' : prefs.outputMode);
      dispatch(k === 'loopback' ? { type: 'start-loopback', plan: runPlan } : { type: 'start-playalong', plan: runPlan });
      const progress = { onSound: (index: number) => alive.current && dispatch({ type: 'sound', index }) };
      void (async () => {
        try {
          const route = await unlocked;
          if (k === 'loopback') {
            const outcome = await services.runLoopback({ ...progress, onBurst: (attempt) => alive.current && dispatch({ type: 'burst', attempt }) });
            if (outcome.accepted && outcome.calibration) await services.save(outcome.calibration);
            const warnings = warningsFor({ outputMode: prefs.outputMode, rtlMs: outcome.rtlMs, maxRtlMs: services.maxRtlMs, accepted: outcome.accepted, route, caps, aecSuspected: outcome.aecSuspected });
            if (alive.current) dispatch({ type: 'loopback-done', outcome, warnings });
          } else {
            const outcome = await services.runPlayAlong({ ...progress, onNote: (index, offsetMs) => alive.current && dispatch({ type: 'note', index, offsetMs }) });
            if (outcome.accepted && outcome.calibration) await services.save(outcome.calibration);
            const warnings = warningsFor({ outputMode: prefs.outputMode, rtlMs: outcome.rtlMs, maxRtlMs: services.maxRtlMs, accepted: outcome.accepted, route, caps, aecSuspected: false });
            if (alive.current) dispatch({ type: 'playalong-done', outcome, warnings });
          }
        } catch {
          if (alive.current) dispatch({ type: 'run-error' });
        }
      })();
    },
    [services, prefs.outputMode, caps],
  );

  const start = (): void => run(method);
  const ios = isIos(caps);
  const showMeasured = state.step === 'measured' || state.step === 'finished';
  const canFinish = state.step === 'finished' || (state.step === 'measured' && (state.method === 'play-along' || state.audibility === 'not-really'));
  const outputOptions = OUTPUT_OPTIONS.map((o) => ({ value: o.value, label: text(o.key) }));

  const asking = state.step === 'measured' && state.method === 'loopback' && state.audibility === 'unanswered';
  const showSkip = allowSkip && !mandatory && !running && state.step !== 'finished';
  const failed = state.step === 'loopback-failed' || state.step === 'playalong-failed';
  // The one polite live region: the measuring line, said once per run (never per click, and not again when the burst repeats).
  const live = running ? text(kind === 'loopback' ? 'onboarding.timing.measuring' : 'onboarding.timing.measuringPlayAlong') : '';
  const preview = kind === 'loopback' ? text('calibrate.preview.loopback', { seconds: plan.seconds }) : text('calibrate.preview.playAlong', { seconds: plan.seconds, clicks: plan.sounds });
  const loopbackFail = state.failure && LOOPBACK_FAIL[state.failure] ? (LOOPBACK_FAIL[state.failure] as TextKey) : 'calibrate.fail.loopback.few';
  // Inside the result, under the measured number (R80); never stacked above the card.
  const warningBanners = shownWarnings(state.warnings).map((w) => (
    <Banner
      key={w.id}
      tone={w.tone}
      text={w.id === 'delay' ? text(WARNING_KEY[w.id], { ms: Math.round(state.rtlMs ?? 0) }) : text(WARNING_KEY[w.id])}
      {...(w.id === 'delay' && !running ? { action: { label: text('action.recalibrate'), onClick: () => run(kind) } } : {})}
    />
  ));
  const doneLabel = text(wizard ? 'action.next' : 'action.continue');
  const heard = found(state);
  const total = state.clicksScheduled ?? 0;
  const playAlongPlan = services.plan('wired');
  const footer: CalFooter = {
    primary:
      state.step === 'idle'
        ? { label: text('onboarding.timing.start'), onClick: start, disabled: mic.busy, ...(mic.busy ? { describedBy: LOCKED_ID } : {}) }
        : running
          ? { label: text('calibrate.listening'), onClick: () => undefined, loading: true }
          : state.step === 'loopback-failed'
            ? { label: text('onboarding.timing.retry'), onClick: () => run('loopback') }
            : state.step === 'playalong-failed'
              ? { label: text('action.tryAgain'), onClick: () => run('play-along') }
              : canFinish || (state.step === 'finished' && state.estimate)
                ? { label: doneLabel, onClick: () => onDone(state.estimate ? 'estimate' : 'calibrated', state.rtlMs === null ? null : Math.round(state.rtlMs)) }
                : { label: doneLabel, onClick: () => undefined, disabled: true, describedBy: `${titleId}-ask` },
    skip: showSkip ? { label: text('onboarding.timing.skip'), onClick: () => onDone('skipped') } : null,
    note: showSkip && (state.step === 'idle' || failed) ? text('onboarding.timing.skipNote') : null,
  };
  const section = (
    <section ref={cardRef} className="cal cal-wizard" data-testid="calibration-card" data-variant={variant} data-step={state.step} aria-labelledby={titleId}>
      <h2 id={titleId} className="ob-stage-title" tabIndex={-1}>
        {text('onboarding.timing.title')}
        {ios ? <span className="cal-beta">{` ${text('app.beta')}`}</span> : null}
      </h2>
      <p className="ob-text">{text('onboarding.timing.body')}</p>
      {wizard ? (
        <p className="ob-note" data-testid="cal-once">
          <Glyph id="info" size={16} />
          <span>{text('onboarding.timing.once')}</span>
        </p>
      ) : null}
      {mandatory ? <p className="ob-hint">{text('onboarding.calibration.iosNote')}</p> : null}
      {wizard ? null : (
      <dl className="cal-io" data-testid="cal-io">
        <div className="cal-io-row">
          <dt className="cal-label">{text('onboarding.timing.output')}</dt>
          <dd className="cal-io-value">
            <Select ariaLabel={text('onboarding.timing.output')} options={outputOptions} value={prefs.outputMode} disabled={running} describedBy={LOCKED_ID} onChange={(v) => changePrefs({ outputMode: v as OutputMode })} />
          </dd>
        </div>
        <div className="cal-io-row">
          <dt className="cal-label">{text('calibrate.in.label')}</dt>
          <dd className="cal-io-value cal-io-mic" data-testid="cal-mic">
            <MicPicker view={mic} ariaLabel={text('calibrate.in.label')} disabled={running || mic.busy} describedBy={LOCKED_ID} glyph />
          </dd>
        </div>
      </dl>
      )}
      {(running ? !wizard : mic.busy) ? <p id={LOCKED_ID} className="cal-locked">{text(running ? 'calibrate.devicesLocked' : 'audio.input.changing')}</p> : null}
      {state.step === 'idle' ? (
        <p className="cal-step-text" data-testid="cal-instruction">
          {preview}
        </p>
      ) : null}
      <p className="cal-now ui-visually-hidden" role="status" aria-live="polite" data-testid="cal-now">
        {live}
      </p>
      {running ? <OnePass key={state.burst} progress={passProgress(state)} kind={kind} /> : null}
      {!wizard && kind === 'play-along' && state.plan ? (
        <div className="cal-notes">
          <Dots state={state} total={plan.sounds} />
          {state.dots.some((d) => d === 'heard' || d === 'missed') ? <Count state={state} total={plan.sounds} /> : null}
        </div>
      ) : null}
      {state.step === 'loopback-failed' ? (
        <p className="cal-wizard-fail" role="alert" data-testid="cal-fail">
          {state.errored ? text('calibrate.fail.error') : state.failure === 'too-few-clicks' || !state.failure ? text('onboarding.timing.failFew', { found: state.clicksFound ?? heard, total }) : text(loopbackFail, { found: state.clicksFound ?? 0, total })}
        </p>
      ) : null}
      {state.step === 'playalong-running' ? <p className="cal-pulse">{text('calibrate.playAlong.playNow')}</p> : null}
      {showMeasured && state.rtlMs !== null ? (
        <div className="cal-result" data-testid="cal-result">
          <p className="cal-wizard-pass">
            <Glyph id="check" size={16} />
            <span>{text('onboarding.timing.pass', { ms: Math.round(state.rtlMs) })}</span>
          </p>
          {warningBanners}
          {!wizard && !running && !state.estimate ? <Button label={text('action.recalibrate')} variant="quiet" size="compact" onClick={() => run(kind)} /> : null}
        </div>
      ) : null}
      {state.step === 'loopback-failed' && !state.errored ? (
        <>
          <p className="ob-because">
            <b>{text('onboarding.timing.becauseClicks.lead')}</b> {text('onboarding.timing.becauseClicks')}
          </p>
          <div className="ob-alt" data-testid="cal-play-along">
            <div className="ob-alt-text">
              <p className="ob-alt-title">{text('action.playAlongInstead')}</p>
              <p className="ob-hint">{text('onboarding.timing.playAlong.body', { clicks: playAlongPlan.sounds, seconds: playAlongPlan.seconds })}</p>
            </div>
            <Button label={text('calibrate.stage.playAlong')} variant="secondary" onClick={() => run('play-along')} />
          </div>
        </>
      ) : null}
      {state.step === 'playalong-failed' ? (
        <div className="cal-wizard-fail-block" role="alert" data-testid="cal-fail">
          <p className="cal-wizard-fail">{state.errored ? text('calibrate.fail.error') : text('calibrate.fail.playAlong')}</p>
          {state.playAlongFailures >= 2 ? (
            <>
              <p className="ob-because">
                <b>{text('onboarding.timing.becausePlayAlong.lead')}</b> {text('onboarding.timing.becausePlayAlong')}
              </p>
              <Button label={text('action.useEstimate')} onClick={() => dispatch({ type: 'use-estimate' })} />
            </>
          ) : null}
        </div>
      ) : null}
      {asking ? (
        <div className="cal-audibility" role="group" aria-labelledby={`${titleId}-ask`}>
          <p className="cal-step-text" id={`${titleId}-ask`}>
            {text('calibrate.audibility.question')}
          </p>
          <p className="cal-why">{text('calibrate.audibility.why')}</p>
          <div className="cal-actions">
            <Button label={text('calibrate.audibility.yes')} variant="secondary" onClick={() => dispatch({ type: 'audibility', answer: 'yes' })} />
            <Button label={text('calibrate.audibility.no')} onClick={() => dispatch({ type: 'audibility', answer: 'not-really' })} />
          </div>
        </div>
      ) : null}
      {state.audibility === 'not-really' ? (
        <p className="cal-step-text" data-testid="cal-audibility-hint">
          {text('calibrate.audibility.hint')}
        </p>
      ) : null}
      {state.estimate ? <p className="cal-step-text">{text('calibrate.estimateUsed')}</p> : null}
      {!running && state.checks ? (
        <details className="ob-details" data-testid="cal-details">
          <summary>{text('onboarding.details')}</summary>
          <div className="ob-details-body">
            <Checks checks={state.checks} />
            <Button label={text('action.exportDiagnostics')} variant="tertiary" size="compact" onClick={() => services.exportDiagnostics(diagnosticsWithResult((state.checks as SelfTestOutcome).diagnosticsJson, state))} />
          </div>
        </details>
      ) : null}
      {wizard ? (
        renderFooter?.(footer)
      ) : (
        <div className="cal-footer">
          {footer.skip ? <Button label={footer.skip.label} variant="quiet" onClick={footer.skip.onClick} /> : null}
          {footer.primary ? (
            <Button
              label={footer.primary.label}
              variant="primary"
              onClick={footer.primary.onClick}
              disabled={footer.primary.disabled ?? false}
              loading={footer.primary.loading ?? false}
              {...(footer.primary.describedBy ? { 'aria-describedby': footer.primary.describedBy } : {})}
            />
          ) : null}
        </div>
      )}
      {!wizard && footer.note ? <p className="cal-skip-hint">{text('calibrate.skipHint')}</p> : null}
    </section>
  );
  // The setup wizard draws the card's actions in its footer; #/calibrate shows the same card in a card of its own.
  return wizard ? section : <Card className="cal-card">{section}</Card>;
}
