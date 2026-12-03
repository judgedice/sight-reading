import './domain.css';

export interface DifficultyMeterProps {
  /** The difficulty, from 1: that many segments are filled. */
  level: number;
  /** How many difficulties there are (PLAN R91: eleven on the player's ladder). Default `DIFFICULTY_SEGMENTS`. */
  max?: number;
  /** 1-based segments with no music for this instrument: hollow with a dashed edge. */
  noMusic?: readonly number[];
}

export const DIFFICULTY_SEGMENTS = 10;

export type DifficultySegmentState = 'filled' | 'empty' | 'no-music';

/** State of each segment, in order (ten unless `max` says otherwise). No music wins over filled or empty. */
export function difficultySegments(level: number, noMusic: readonly number[] = [], max: number = DIFFICULTY_SEGMENTS): DifficultySegmentState[] {
  const filled = Number.isFinite(level) ? Math.min(max, Math.max(0, Math.round(level))) : 0;
  return Array.from({ length: max }, (_, i) => {
    const n = i + 1;
    if (noMusic.includes(n)) return 'no-music';
    return n <= filled ? 'filled' : 'empty';
  });
}

/** One segment per difficulty (06 6.4): filled `accent`, empty `track`, hollow dashed where there is no music. Decorative: the stepper reads "2 of 11". */
export function DifficultyMeter({ level, noMusic, max }: DifficultyMeterProps) {
  return (
    <span className="dom-diff" aria-hidden="true">
      {difficultySegments(level, noMusic, max).map((state, i) => (
        <span key={i} className="dom-diff-seg" data-state={state} />
      ))}
    </span>
  );
}
