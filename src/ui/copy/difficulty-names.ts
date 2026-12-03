/**
 * What a difficulty is called (PLAN R91, the owner's ladder): "1 Simple scales", "2 Harder scales", "3 Sight reading".
 * Wherever a difficulty is chosen or shown it carries its number and this plain name. A difficulty is a scales rung
 * for an instrument that has a scale set there (`config/scales.json`); for any other instrument, and from 3 up, it is
 * sight reading.
 */
import { copy, isCopyKey } from './copy.ts';

export type DifficultyKind = 'scales' | 'pieces';

/** "Simple scales", "Harder scales" or "Sight reading". */
export function difficultyName(level: number, kind: DifficultyKind): string {
  if (kind === 'scales') {
    const key = `difficulty.name.scales.${level}`;
    return isCopyKey(key) ? copy(key) : copy('scales.chooser.title');
  }
  return copy('difficulty.name.pieces');
}

/**
 * "1 Simple scales", "3 Sight reading": the number with its name, beside a "Difficulty" label. Each is a string of its
 * own in the catalogue (not a number glued to a name), so the copy check can tell it from any other two words.
 */
export function difficultyLabel(level: number, kind: DifficultyKind): string {
  if (kind === 'scales') {
    const key = `difficulty.label.scales.${level}`;
    if (isCopyKey(key)) return copy(key);
  }
  return copy('difficulty.label.pieces', { level });
}

/** "Difficulty 3 · Sight reading": the same, standing alone. */
export function difficultyFull(level: number, kind: DifficultyKind): string {
  return copy('difficulty.full', { level, name: difficultyName(level, kind) });
}
