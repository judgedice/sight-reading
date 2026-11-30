/**
 * From per-glyph class probabilities to a chord symbol (pure): a beam over the likely readings, each checked against the
 * chord grammar, plus the grammar's fuzzy suggestions for what the glyphs alone could not settle.
 */
import { REJECT } from './glyph-classes.ts';
import type { ChordGrammar, ChordSuggestion } from './types.ts';

export interface DecodeResult {
  /** Top-1 glyph string with flat and sharp spelled as ♭ and ♯. */
  readonly raw: string;
  readonly suggestions: readonly ChordSuggestion[];
  readonly chosen: string | null;
  readonly confidence: number;
  /** False when the first glyph is not a note name: the blob is not a chord symbol (a notehead, a word, a number). */
  readonly looksLikeChord: boolean;
}

const spell = (s: string): string => s.replace(/b/g, '♭').replace(/#/g, '♯');

interface Beam {
  readonly text: string;
  readonly logp: number;
  readonly minp: number;
}

export interface DecodeOptions {
  readonly beamWidth?: number;
  readonly perGlyph?: number;
}

/** Display form a grammar will accept: a trailing full stop ("alt.") is dropped. */
const tidy = (s: string): string => s.replace(/\.+$/, '').replace(/,/g, '');

export function decodeGlyphs(probs: readonly Float32Array[], classes: readonly string[], grammar: ChordGrammar, opts: DecodeOptions = {}): DecodeResult {
  const width = opts.beamWidth ?? 24;
  const per = opts.perGlyph ?? 3;
  if (probs.length === 0) return { raw: '', suggestions: [], chosen: null, confidence: 0, looksLikeChord: false };
  const first = probs[0]!;
  let rootP = 0;
  for (let k = 0; k < classes.length; k++) if ('ABCDEFG'.includes(classes[k]!)) rootP += first[k]!;
  let beams: Beam[] = [{ text: '', logp: 0, minp: 1 }];
  let top1 = '';
  let top1logp = 0;
  for (const p of probs) {
    const order = [...p.keys()].sort((a, b) => p[b]! - p[a]!);
    top1 += order[0] === classes.indexOf(REJECT) ? '?' : classes[order[0]!]!;
    top1logp += Math.log(Math.max(1e-6, p[order[0]!]!));
    const next: Beam[] = [];
    for (const b of beams) {
      for (const k of order.slice(0, per)) {
        const pk = p[k]!;
        if (pk < 0.02 && k !== order[0]) continue;
        const cls = classes[k]!;
        next.push({ text: b.text + (cls === REJECT ? '?' : cls), logp: b.logp + Math.log(Math.max(1e-6, pk)), minp: Math.min(b.minp, pk) });
      }
    }
    beams = next.sort((a, b) => b.logp - a.logp).slice(0, width);
  }
  const rawText = spell(top1);
  const total = beams.reduce((a, b) => a + Math.exp(b.logp), 0);
  const scored = new Map<string, number>();
  for (const b of beams) {
    const text = tidy(spell(b.text));
    if (text.includes('?') || grammar.parse(text) === null) continue;
    const display = grammar.canonical?.(text) ?? text;
    scored.set(display, (scored.get(display) ?? 0) + Math.exp(b.logp) / total);
  }
  const fromBeams = [...scored].map(([display, score]) => ({ display, score }));
  const fuzzy = rawText.includes('?') || fromBeams.length === 0 ? grammar.suggest(tidy(rawText.replace(/\?/g, ''))) : grammar.suggest(tidy(rawText));
  const merged = new Map<string, number>();
  for (const s of fromBeams) merged.set(s.display, s.score);
  const geo = Math.exp(top1logp / probs.length);
  for (const s of fuzzy) {
    // A fuzzy match is weaker evidence than a beam the grammar accepted outright, which keeps its own score.
    if (!merged.has(s.display)) merged.set(s.display, s.score * 0.7 * Math.min(1, 0.5 + geo));
  }
  // A note name is the glyph the reader gets right most often: a suggestion that swaps a confidently read root loses half.
  let rootConfidence = 0;
  for (let k = 0; k < classes.length; k++) if (classes[k] === top1[0]) rootConfidence = first[k]!;
  const suggestions = [...merged]
    .map(([display, score]) => ({ display, score: Math.round((rootConfidence >= 0.8 && display[0] !== top1[0] ? score * 0.5 : score) * 1000) / 1000 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const best = suggestions[0];
  const exact = best !== undefined && fromBeams.some((s) => s.display === best.display);
  const confidence = best === undefined ? 0 : Math.max(0, Math.min(1, exact ? best.score * Math.min(1, 0.4 + geo) * 1.05 : best.score * 0.7));
  return {
    raw: rawText,
    suggestions,
    chosen: best !== undefined && confidence >= 0.1 ? best.display : null,
    confidence: Math.round(confidence * 1000) / 1000,
    looksLikeChord: rootP >= 0.4,
  };
}
