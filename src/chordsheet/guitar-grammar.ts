/** The real chord grammar: src/guitar's strict parser and fuzzy matcher behind the page reader's `ChordGrammar`. */
import { formatChordSymbol, isParseError, parseChordSymbol, rankChordSymbols } from '../guitar/index.ts';
import type { ChordGrammar } from './types.ts';

/** Edit-distance cost (0 exact, about 0.4 a known misreading, 1 a wrong character) to a 0..1 score. */
const scoreOf = (cost: number): number => Math.exp(-0.9 * cost);

export const guitarGrammar: ChordGrammar = {
  parse(text) {
    const r = parseChordSymbol(text);
    return isParseError(r) ? null : r;
  },
  suggest(text) {
    return rankChordSymbols(text, 5).map((s) => ({ display: formatChordSymbol(s.chord, 'jazz'), score: scoreOf(s.cost) }));
  },
  canonical(text) {
    const r = parseChordSymbol(text);
    return isParseError(r) ? null : formatChordSymbol(r, 'jazz');
  },
};
