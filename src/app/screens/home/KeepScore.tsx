/**
 * "Keep my score" and the timing status beside it (R90). One tick replaces the Practice and Ranked choice: ticked is
 * what the code calls ranked, unticked is practice. When a kept score is not possible (the `rankedAvailability`
 * reasons) the box is unavailable and the line under it says why, with the fix. The timing status is one small icon:
 * a green check when this sound setup is calibrated (nothing else), an exclamation with "Calibrate timing" when it is
 * not, or went stale, or the sound setup changed. The two differ by shape, never by colour alone.
 */
import { useId } from 'react';
import { copy } from '../../../ui/copy/copy.ts';
import { CalStatusPill } from '../../../ui/components/calibration-status/index.ts';
import type { RankedBlock } from '../../../ui/components/setup/index.ts';
import { Glyph } from '../../../ui/primitives/Glyph.tsx';
import type { CalStatus } from '../../compose/calibration-status.ts';

export interface TimingStatusProps {
  status: CalStatus;
  /** Opens calibration (the "Calibrate timing" button and the long-delay popover's action). */
  onCalibrate: () => void;
  onSettings: () => void;
}

/**
 * The timing status of the current sound setup, from the one status the app already has (`calibrationStatus`, the same
 * predicate as `rankedAvailability`). A measured delay above the ceiling keeps R80's wording: the status pill with the
 * number first in its "Why?" popover.
 */
export function TimingStatus({ status, onCalibrate, onSettings }: TimingStatusProps) {
  if (status.state === 'ok') {
    const text = copy('home.timing.ok');
    return (
      <span className="home-timing home-timing-ok" role="img" aria-label={text} tabIndex={0} data-tip={text} data-testid="timing-ok">
        <Glyph id="check-ui" size={20} />
      </span>
    );
  }
  if (status.state === 'delay') {
    return <CalStatusPill status={status} variant="header" onCalibrate={onCalibrate} onSettings={onSettings} />;
  }
  // A measured calibration that went out of date says so and offers "Calibrate again"; only a device never calibrated says "Calibrate timing".
  if (status.state === 'stale') {
    return (
      <button type="button" className="home-timing home-timing-warn" data-testid="timing-calibrate" data-state="stale" onClick={onCalibrate}>
        <Glyph id="caution" size={20} />
        <span>{copy('home.timing.stale')}</span>
        <span className="home-timing-action">{copy('action.recalibrate')}</span>
      </button>
    );
  }
  return (
    <button type="button" className="home-timing home-timing-warn" data-testid="timing-calibrate" onClick={onCalibrate}>
      <Glyph id="caution" size={20} />
      <span>{copy('home.timing.calibrate')}</span>
    </button>
  );
}

export interface KeepScoreProps {
  checked: boolean;
  /** Why a kept score is not possible now, or null. */
  block: RankedBlock | null;
  onChange: (on: boolean) => void;
  /** "Turn on the microphone first": the fix for the microphone reason. */
  onTurnOnMic: () => void;
  /** The timing status, drawn at the end of the line. */
  timing?: React.ReactNode;
  /** The calibration reason is an out-of-date measured calibration, not a device never calibrated. */
  stale?: boolean;
}

export function KeepScore({ checked, block, onChange, onTurnOnMic, timing, stale = false }: KeepScoreProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const blocked = block !== null;
  const reason =
    block === 'mic' ? (
      <button type="button" className="su-link" data-keep-fix="mic" onClick={onTurnOnMic}>
        {copy('home.keep.blocked.mic')}
      </button>
    ) : block === 'calibration' ? (
      copy(stale ? 'home.keep.blocked.stale' : 'home.keep.blocked.calibration')
    ) : block === 'delay' ? (
      copy('home.keep.blocked.delay')
    ) : null;
  return (
    <div className="home-keep setup-slot" data-testid="keep-score" data-setup-row="keep" data-blocked={block ?? undefined}>
      <div className="home-keep-line">
        <label className="home-keep-box">
          <input
            type="checkbox"
            className="home-keep-input"
            checked={checked && !blocked}
            aria-disabled={blocked ? 'true' : undefined}
            aria-describedby={hintId}
            onChange={(e) => {
              if (!blocked) onChange(e.currentTarget.checked);
            }}
          />
          <span className="home-keep-label">{copy('home.keep.label')}</span>
        </label>
        {timing ? <span className="home-keep-timing">{timing}</span> : null}
      </div>
      <p id={hintId} className="su-hint home-keep-hint">
        {blocked ? reason : copy('home.keep.hint')}
      </p>
    </div>
  );
}
