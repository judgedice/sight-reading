/**
 * Echo-cancellation signature of a measuring burst (01 §7.8, 05 §4 gate (c); PLAN R95). Pure.
 *
 * Echo cancellers let the first transients through while they converge, then cancel what the speaker plays. Before R95
 * a test tone after the clicks showed this (it arrived far below the level the clicks predicted). The burst shows the
 * same thing with no extra sound: loopback failed on the built-in speaker, the first clicks arrived, and the later ones
 * did not (or arrived more than `AEC_MARGIN_DB` quieter).
 */
import type { AudioRouteInfo } from '../core/types.ts';
import type { ClickArrival } from './arrivals.ts';
import { median } from './stats.ts';

/** The AEC signature: later clicks captured more than this below the first ones, dB (01 §7.8). */
export const AEC_MARGIN_DB = 20;
/** The clicks an echo canceller is expected to let through before it converges. */
export const AEC_EARLY_CLICKS = 3;

export interface AecInput {
  loopbackAccepted: boolean;
  route: Pick<AudioRouteInfo, 'inputKind' | 'outputMode'>;
  /** The burst's timed clicks, in the order they played. */
  arrivals: readonly Pick<ClickArrival, 'peakDb'>[];
}

export interface AecVerdict {
  suspected: boolean;
  /** Found among the first `AEC_EARLY_CLICKS` clicks, and among the second half of the burst. */
  earlyFound: number;
  lateFound: number;
  /** Median peak of the early clicks minus that of the late ones, dB; null without both. */
  fadeDb: number | null;
}

export function aecSignature(i: AecInput): AecVerdict {
  const early = i.arrivals.slice(0, AEC_EARLY_CLICKS);
  const late = i.arrivals.slice(Math.max(AEC_EARLY_CLICKS, Math.ceil(i.arrivals.length / 2)));
  const peaks = (xs: readonly Pick<ClickArrival, 'peakDb'>[]): number[] => xs.filter((a) => a.peakDb !== null).map((a) => a.peakDb as number);
  const e = peaks(early);
  const l = peaks(late);
  const fadeDb = e.length && l.length ? median(e) - median(l) : null;
  const builtInSpeaker = i.route.outputMode === 'speakers' && i.route.inputKind === 'built-in';
  const faded = e.length >= 2 && late.length >= 2 && (l.length <= 1 || (fadeDb !== null && fadeDb > AEC_MARGIN_DB));
  return { suspected: !i.loopbackAccepted && builtInSpeaker && faded, earlyFound: e.length, lateFound: l.length, fadeDb };
}
