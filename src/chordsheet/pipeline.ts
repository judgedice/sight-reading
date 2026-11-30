/**
 * The whole page reading in one pure function: grey pixels in, chord items and system geometry out. It runs the same in
 * Node (tests, tools) and in the worker. Nothing here touches the DOM, the network or a clock.
 */
import { labelBlobs, mergeGlyphs, segmentBand, splitTouching, type Candidate, type Glyph } from './candidates.ts';
import { decodeGlyphs } from './decode.ts';
import { REJECT } from './glyph-classes.ts';
import { estimatePageCap, glyphFeatures, hasCrossbar, hasSolidCore, textLine } from './glyph-features.ts';
import { mlpPredict, type MlpWeights } from './mlp.ts';
import { analyseLayout, boxToPage, systemsToPage } from './layout.ts';
import type { ChordGrammar, ChordItem, GrayImage, PageReading, ReadProgress } from './types.ts';

export class ReadCancelled extends Error {
  constructor() {
    super('Page reading was cancelled.');
    this.name = 'ReadCancelled';
  }
}

export interface ReadDeps {
  readonly grammar: ChordGrammar;
  readonly model: MlpWeights;
  /** Replaces the network's glyph probabilities (tests that need glyphs the network was not trained on). */
  readonly classify?: (features: Float32Array) => Float32Array;
}

export interface ReadHooks {
  onProgress?(p: ReadProgress): void;
  /** Polled between stages and per candidate; return true to stop (the call then throws ReadCancelled). */
  cancelled?(): boolean;
  /** Millisecond clock for the timings; without one the timings are 0. */
  now?(): number;
}

/** A filled, wider-than-tall blob as the first glyph of a candidate is a notehead, never a note name (see also hasSolidCore). */
function isNotehead(g: Glyph): boolean {
  const area = g.blobs.reduce((a, b) => a + b.area, 0);
  return g.box.w >= 1.15 * g.box.h && area / (g.box.w * g.box.h) >= 0.55;
}

export function readPageGray(gray: GrayImage, pageIndex: number, deps: ReadDeps, hooks: ReadHooks = {}): PageReading {
  const now = hooks.now ?? ((): number => 0);
  const timings: Record<string, number> = {};
  const check = (): void => {
    if (hooks.cancelled?.()) throw new ReadCancelled();
  };
  const progress = (stage: ReadProgress['stage'], fraction: number): void => hooks.onProgress?.({ stage, fraction });
  let t = now();
  const lap = (name: string): void => {
    const n = now();
    timings[name] = Math.round(n - t);
    t = n;
  };
  progress('prepare', 0);
  check();
  const layout = analyseLayout(gray);
  lap('layout');
  progress('layout', 0.3);
  check();
  const { width: w, height: h } = gray;
  const systems = systemsToPage(layout, w, h);
  const perSystem: { index: number; spacing: number; xMin: number; candidates: Candidate[] }[] = [];
  layout.staves.forEach((st, i) => {
    const blobs = labelBlobs(layout.ink, w, h, layout.bands[i]!);
    const cands = segmentBand(blobs, { spacing: st.spacing }).filter((c) => c.box.x + c.box.w >= st.xMin + 4 * st.spacing);
    perSystem.push({ index: i, spacing: st.spacing, xMin: st.xMin, candidates: cands });
  });
  lap('candidates');
  progress('candidates', 0.4);
  check();
  const all = perSystem.flatMap((s) => s.candidates);
  const meanSpacing = layout.staves.length > 0 ? layout.staves.reduce((a, s) => a + s.spacing, 0) / layout.staves.length : 16;
  const cap = estimatePageCap(all, meanSpacing);
  const items: ChordItem[] = [];
  let done = 0;
  for (const sys of perSystem) {
    const bars = layout.bars[sys.index]!;
    let n = 0;
    for (const c of sys.candidates) {
      check();
      const glyphs = mergeGlyphs(splitTouching(c.blobs, cap));
      if (isNotehead(glyphs[0]!) || hasSolidCore(glyphs[0]!, cap)) continue;
      const line = textLine(glyphs, cap);
      const probs = glyphs.map((g) => {
        const p = (deps.classify ?? ((f: Float32Array) => mlpPredict(deps.model, f)))(glyphFeatures(g, line));
        // An A without a crossbar is an accent mark (a caret over a note), whatever the network thinks.
        const a = deps.model.classes.indexOf('A');
        const reject = deps.model.classes.indexOf(REJECT);
        if (a >= 0 && reject >= 0 && p[a]! > 0.3 && !hasCrossbar(g)) {
          p[reject] = p[reject]! + p[a]!;
          p[a] = 0.0001;
        }
        return p;
      });
      const dec = decodeGlyphs(probs, deps.model.classes, deps.grammar);
      done++;
      progress('recognise', 0.4 + 0.6 * (done / Math.max(1, all.length)));
      if (!dec.looksLikeChord) continue;
      const pad = 2;
      const box = boxToPage({ x: c.box.x - pad, y: c.box.y - pad, w: c.box.w + 2 * pad, h: c.box.h + 2 * pad }, w, h, layout.correction);
      const barIndex = bars.length === 0 ? null : bars.filter((bx) => bx <= c.box.x + 0.3 * sys.spacing).length;
      items.push({
        id: `p${pageIndex}s${sys.index}c${n++}`,
        systemIndex: sys.index,
        barIndex,
        box,
        raw: dec.raw,
        suggestions: dec.suggestions,
        chosen: dec.chosen,
        confidence: dec.confidence,
      });
    }
  }
  lap('recognise');
  progress('done', 1);
  return {
    pageIndex,
    width: w,
    height: h,
    skewDegrees: Math.round(layout.skewDegrees * 100) / 100,
    systems,
    items,
    candidateCount: all.length,
    timings,
  };
}
