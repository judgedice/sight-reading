// Copy for the Guitar chords section (PLAN R87). A catalogue of its own so the section's text loads with its lazy chunk
// and not with the app shell. Same formatter, same rules as en.json (sentence case, British spelling, no exclamation marks).
import chords from './chords.json';
import { formatMessage, type CopyVars } from './copy.ts';

export type ChordsKey = keyof typeof chords;

const catalogue: Readonly<Record<ChordsKey, string>> = chords;

export const chordsKeys: readonly ChordsKey[] = Object.keys(chords) as ChordsKey[];

/** The Guitar chords string for a key, formatted with the given variables. */
export function chordsCopy(key: ChordsKey, vars: CopyVars = {}): string {
  return formatMessage(catalogue[key], vars);
}
