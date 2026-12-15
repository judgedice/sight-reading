/**
 * What a calibration run will play, for the screen (presentation only; 04 §5.9). Every count comes from
 * `config/measurement-budget.json` and the run's own constants, so the screen always matches what is heard.
 * Pure.
 */
import type { OutputMode } from '../core/types.ts';
import { CLOCK_RATE_SEC } from './clock-rate.ts';
import { BURST_GAP_SEC, type CalibrationBudget } from './loopback.ts';
import { PLAY_ALONG_LEAD_SEC, SILENCE_SEC, type CalibrationStageId } from './run.ts';

export interface CalibrationPlan {
  /** What the run plays: the measuring burst on speakers, the play-along clicks otherwise. */
  stage: CalibrationStageId;
  /** Sounds the player hears (clicks). */
  sounds: number;
  /** About how long the sounds last, seconds, to one decimal (the burst: first click to last). */
  soundSeconds: number;
  /** About how long the whole run takes (the silent clock check included), seconds: the burst to the second, play along rounded up to 5. */
  seconds: number;
}

const roundUp5 = (sec: number): number => Math.max(5, Math.ceil(sec / 5) * 5);
const round1 = (sec: number): number => Math.round(sec * 10) / 10;

export function calibrationPlan(budget: CalibrationBudget, outputMode: OutputMode): CalibrationPlan {
  if (outputMode !== 'speakers') {
    const n = budget.playAlong.clicks;
    const span = (n - 1) * (60 / budget.playAlong.bpm);
    const sec = CLOCK_RATE_SEC + PLAY_ALONG_LEAD_SEC + span + budget.playAlong.maxRtlMs / 1000 + 0.4;
    return { stage: 'play-along', sounds: n, soundSeconds: round1(span), seconds: roundUp5(sec) };
  }
  const n = budget.loopback.clicks + budget.loopback.templateClicks;
  const span = (n - 1) * ((BURST_GAP_SEC[0] + BURST_GAP_SEC[1]) / 2);
  const sec = CLOCK_RATE_SEC + 0.1 + SILENCE_SEC + span + budget.loopback.maxRtlMs / 1000 + 0.1;
  return { stage: 'timing', sounds: n, soundSeconds: round1(span), seconds: Math.round(sec) };
}
