/**
 * Trains the chord glyph classifier from fonts rasterised in Chromium (not shipped: only the weights are).
 *   pnpm exec tsx tools/chordsheet/train-glyphs.ts [--write] [--hidden 64] [--per-class 800]
 * Without --write it only reports accuracy. The validation score is on fonts the model never saw.
 * Output: src/chordsheet/glyph-model.generated.ts.
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../../src/core/rng.ts';
import { labelBlobs, mergeGlyphs } from '../../src/chordsheet/candidates.ts';
import { binarize, resizeGray, rotateGray } from '../../src/chordsheet/gray.ts';
import { FEATURE_LENGTH, glyphFeatures } from '../../src/chordsheet/glyph-features.ts';
import { GLYPH_CLASSES, REJECT } from '../../src/chordsheet/glyph-classes.ts';
import type { GrayImage } from '../../src/chordsheet/types.ts';
import { CANVAS_SIZE, GLYPH_RENDER_SCRIPT } from './glyph-render-script.ts';

const arg = (name: string, d: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1]! : d;
};
const WRITE = process.argv.includes('--write');
const HIDDEN = Number(arg('--hidden', '64'));
const PER_CLASS = Number(arg('--per-class', '800'));

interface FontSpec {
  family: string;
  weight: number;
  style?: string;
  /** Repo font file loaded under `family`. */
  file?: string;
  /** Characters the font lacks (so the canvas would fall back to another font). */
  lacks?: string;
}
const NO_SYMBOLS = '♭♯∅△⌀';
const FONTS: FontSpec[] = [
  { family: 'DejaVu Sans', weight: 400 },
  { family: 'DejaVu Sans', weight: 700 },
  { family: 'DejaVu Serif', weight: 400 },
  { family: 'Liberation Sans', weight: 400, lacks: '♭∅△⌀' },
  { family: 'Liberation Sans', weight: 700, lacks: '♭∅△⌀' },
  { family: 'Liberation Serif', weight: 400, lacks: '♭∅△⌀' },
  { family: 'FreeSans', weight: 400 },
  { family: 'FreeSans', weight: 400, style: 'italic' },
  { family: 'FreeSerif', weight: 400 },
  { family: 'Carlito', weight: 400, lacks: NO_SYMBOLS },
  { family: 'Carlito', weight: 700, lacks: NO_SYMBOLS },
  { family: 'Caladea', weight: 400, lacks: NO_SYMBOLS },
  { family: 'Inter', weight: 300, lacks: '♭♯' },
  { family: 'Inter', weight: 400, lacks: '♭♯' },
  { family: 'Inter', weight: 500, lacks: '♭♯' },
  { family: 'Inter', weight: 700, lacks: '♭♯' },
  { family: 'Source Serif 4', weight: 400, file: 'src/ui/fonts/source-serif-4-latin-wght-normal.woff2', lacks: NO_SYMBOLS + 'Δ' },
  { family: 'IPAGothic', weight: 400, lacks: '♭♯' },
  { family: 'JetBrains Mono', weight: 400, lacks: NO_SYMBOLS },
];
/** Fonts kept out of training to measure generalisation. */
const HELD_OUT = new Set(['Carlito:400', 'Liberation Serif:400', 'FreeSans:400:italic', 'Inter:500']);
const keyOf = (f: FontSpec): string => `${f.family}:${f.weight}${f.style ? ':' + f.style : ''}`;

/** Source characters per class, with the font family that must draw them when not generic. */
const SOURCES: Record<string, string[]> = {
  b: ['b', '♭'],
  '#': ['#', '♯'],
  '-': ['-', '−', '–'],
  '°': ['°', 'º'],
  ø: ['ø', 'Ø', '∅', '⌀'],
  Δ: ['Δ', '∆', '△'],
  s: ['s', 'S'],
  u: ['u', 'U'],
  l: ['l', 'L'],
  t: ['t', 'T'],
  j: ['j', 'J'],
  i: ['i', 'I'],
  [REJECT]: [...'HKNOPQRVWXYZcefhknoprvwxyzHKNPQRVWXYZ', 'Λ', '^', '∧', '~', '∼', '∞', '*', '"', "'", '`', '_', '|', '=', '·', '•', '˘', '¯'],
};
const SUP_OK = new Set([...'0123456789', 'b', '#', '°', 'ø', 'Δ', '(', ')', '.', ',', '+', 'm', 'a', 'd', 'g', 's', 'u', 'l', 't', 'j', 'i', 'M']);
const sourcesOf = (cls: string): string[] => SOURCES[cls] ?? [cls];

interface RenderedGlyph {
  cls: string;
  font: string;
  cap: number;
  gray: Uint8Array;
}

async function renderAll(): Promise<RenderedGlyph[]> {
  const browser = await chromium.launch({ executablePath: process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.evaluate(GLYPH_RENDER_SCRIPT);
  for (const f of FONTS) {
    if (f.file) await page.evaluate(([n, b, w]) => (window as unknown as { loadFont(n: string, b: string, w: number): Promise<void> }).loadFont(n!, b as string, Number(w)), [f.family, readFileSync(f.file).toString('base64'), f.weight] as const);
  }
  // Bravura and the music text subset only for the accidentals.
  await page.evaluate(([n, b]) => (window as unknown as { loadFont(n: string, b: string): Promise<void> }).loadFont(n!, b!), ['Bravura', readFileSync('src/notation/font/bravura.woff2').toString('base64')] as const);
  const jobs: { job: Record<string, unknown>; cls: string; font: string }[] = [];
  for (const cls of GLYPH_CLASSES) {
    if (cls === REJECT) {
      for (const shape of ['head', 'headstem', 'accent', 'arc', 'bar'])
        for (let k = 0; k < (shape === 'accent' ? 90 : 40); k++) jobs.push({ job: { kind: 'shape', shape, p: [0, 1, 2, 3, 4].map((i) => ((k * 7 + i * 13) % 17) / 16) }, cls, font: 'shape' });
    }
    if (cls === 'Δ') for (let k = 0; k < 12; k++) jobs.push({ job: { kind: 'shape', shape: 'tri', p: [0, 1, 2].map((i) => ((k * 5 + i * 11) % 13) / 12) }, cls, font: 'shape' });
    for (const ch of sourcesOf(cls)) {
      for (const f of FONTS) {
        if (f.lacks?.includes(ch)) continue;
        for (const variant of SUP_OK.has(cls) ? ['plain', 'sup'] : ['plain'])
          jobs.push({ job: { kind: 'glyph', family: f.family, weight: f.weight, style: f.style, ch, variant }, cls, font: keyOf(f) });
      }
      // Bravura draws the accidentals in the engraving shapes a score font uses.
      if (ch === '♭' || ch === '♯') jobs.push({ job: { kind: 'glyph', family: 'Bravura', weight: 400, ch: ch === '♭' ? '' : '', variant: 'plain' }, cls, font: 'Bravura' });
    }
  }
  const out: RenderedGlyph[] = [];
  for (let i = 0; i < jobs.length; i += 200) {
    const batch = jobs.slice(i, i + 200);
    const res = (await page.evaluate((js) => (window as unknown as { renderJobs(j: unknown[]): Promise<{ cap: number; data: string }[]> }).renderJobs(js), batch.map((b) => b.job))) as { cap: number; data: string }[];
    res.forEach((r, k) => out.push({ cls: batch[k]!.cls, font: batch[k]!.font, cap: r.cap, gray: new Uint8Array(Buffer.from(r.data, 'base64')) }));
  }
  await browser.close();
  return out;
}

/** One augmented sample, or null when the glyph did not survive thresholding. */
function augment(g: RenderedGlyph, rng: ReturnType<typeof createRng>): Float32Array | null {
  const S = CANVAS_SIZE;
  const capPx = 9 + 30 * rng.next() ** 1.7; // chord capitals are 9 to 39 px tall in photos; most are small
  const s = capPx / g.cap;
  let img: GrayImage = { width: S, height: S, data: g.gray };
  const angle = (rng.next() - 0.5) * 2 * 0.045;
  if (Math.abs(angle) > 0.002) img = rotateGray(img, angle);
  const sw = Math.max(6, Math.round(S * s));
  img = resizeGray(img, sw, sw);
  const pad = Math.round(capPx * 0.5) + 6;
  const W = sw + 2 * pad;
  const sigma = rng.next() < 0.3 ? 0 : rng.next() * 1.0 * Math.max(0.6, capPx / 20);
  const bg = 200 + rng.next() * 55;
  const ink = rng.next() * 100;
  const grad = (rng.next() - 0.5) * 30;
  const noise = rng.next() * 9;
  const cov = new Float32Array(W * W);
  for (let y = 0; y < sw; y++) for (let x = 0; x < sw; x++) cov[(y + pad) * W + x + pad] = (255 - img.data[y * sw + x]!) / 255;
  const blurred = sigma > 0.25 ? blur(cov, W, W, sigma) : cov;
  const data = new Uint8Array(W * W);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const gauss = (rng.next() + rng.next() + rng.next() - 1.5) * 2 * noise;
      const v = bg + grad * (x / W - 0.5) + (ink - bg) * blurred[y * W + x]! + gauss;
      data[y * W + x] = Math.max(0, Math.min(255, Math.round(v)));
    }
  }
  const ink01 = binarize({ width: W, height: W, data }, Math.max(8, Math.round(1.6 * capPx)));
  const blobs = labelBlobs(ink01, W, W, { x: 0, y: 0, w: W, h: W }).filter((b) => b.area >= 3);
  if (blobs.length === 0) return null;
  const glyphs = mergeGlyphs(blobs);
  let best = glyphs[0]!;
  const area = (gl: (typeof glyphs)[number]): number => gl.blobs.reduce((a, b) => a + b.area, 0);
  for (const gl of glyphs) if (area(gl) > area(best)) best = gl;
  const baseline = (pad + 84 * s) * 1 + (rng.next() - 0.5) * 0.12 * capPx;
  const capHeight = capPx * (0.9 + rng.next() * 0.2);
  return glyphFeatures(best, { capHeight, baseline });
}

function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const k: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  const kn = k.map((v) => v / sum);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += src[y * w + Math.min(w - 1, Math.max(0, x + i))]! * kn[i + r]!;
    tmp[y * w + x] = a;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]! * kn[i + r]!;
    out[y * w + x] = a;
  }
  return out;
}

interface Dataset {
  x: Float32Array[];
  y: Int32Array;
}

function build(glyphs: RenderedGlyph[], perClass: number, seed: number): Dataset {
  const rng = createRng(seed);
  const byClass = new Map<string, RenderedGlyph[]>();
  for (const g of glyphs) byClass.set(g.cls, [...(byClass.get(g.cls) ?? []), g]);
  const x: Float32Array[] = [];
  const y: number[] = [];
  for (const [ci, cls] of GLYPH_CLASSES.entries()) {
    const pool = byClass.get(cls) ?? [];
    if (pool.length === 0) throw new Error(`no glyphs for class ${cls}`);
    const n = cls === REJECT ? Math.round(perClass * 1.5) : perClass;
    let made = 0;
    let guard = 0;
    while (made < n && guard++ < n * 4) {
      const f = augment(pool[rng.int(0, pool.length)]!, rng);
      if (f) {
        x.push(f);
        y.push(ci);
        made++;
      }
    }
  }
  return { x, y: Int32Array.from(y) };
}

// ---- the network ------------------------------------------------------------------------------------------------

interface Net {
  w1: Float32Array;
  b1: Float32Array;
  w2: Float32Array;
  b2: Float32Array;
  mean: Float32Array;
  std: Float32Array;
}

function train(ds: Dataset, hidden: number, epochs: number, seed: number): Net {
  const rng = createRng(seed);
  const n = ds.x.length;
  const D = FEATURE_LENGTH;
  const C = GLYPH_CLASSES.length;
  const mean = new Float32Array(D);
  const std = new Float32Array(D);
  for (const v of ds.x) for (let i = 0; i < D; i++) mean[i]! += v[i]! / n;
  for (const v of ds.x) for (let i = 0; i < D; i++) std[i]! += (v[i]! - mean[i]!) ** 2 / n;
  for (let i = 0; i < D; i++) std[i] = Math.sqrt(std[i]!) + 0.05;
  const gauss = (): number => (rng.next() + rng.next() + rng.next() + rng.next() - 2) * 1.7;
  const w1 = Float32Array.from({ length: hidden * D }, () => gauss() * Math.sqrt(2 / D));
  const w2 = Float32Array.from({ length: C * hidden }, () => gauss() * Math.sqrt(2 / hidden));
  const b1 = new Float32Array(hidden);
  const b2 = new Float32Array(C);
  const params = [w1, b1, w2, b2];
  const m = params.map((p) => new Float32Array(p.length));
  const v = params.map((p) => new Float32Array(p.length));
  const grads = params.map((p) => new Float32Array(p.length));
  const order = Array.from({ length: n }, (_, i) => i);
  const batch = 128;
  let step = 0;
  const xs = ds.x.map((r) => Float32Array.from(r, (val, i) => (val - mean[i]!) / std[i]!));
  for (let ep = 0; ep < epochs; ep++) {
    for (let i = n - 1; i > 0; i--) {
      const j = rng.int(0, i + 1);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const lr = 0.003 * (1 - ep / epochs) + 0.0002;
    for (let s0 = 0; s0 < n; s0 += batch) {
      for (const g of grads) g.fill(0);
      const bs = Math.min(batch, n - s0);
      for (let bi = 0; bi < bs; bi++) {
        const idx = order[s0 + bi]!;
        const x = xs[idx]!;
        const h = new Float32Array(hidden);
        for (let j = 0; j < hidden; j++) {
          let a = b1[j]!;
          for (let i = 0; i < D; i++) a += w1[j * D + i]! * x[i]!;
          h[j] = a > 0 ? a : 0;
        }
        const z = new Float32Array(C);
        let max = -Infinity;
        for (let k = 0; k < C; k++) {
          let a = b2[k]!;
          for (let j = 0; j < hidden; j++) a += w2[k * hidden + j]! * h[j]!;
          z[k] = a;
          if (a > max) max = a;
        }
        let sum = 0;
        for (let k = 0; k < C; k++) {
          z[k] = Math.exp(z[k]! - max);
          sum += z[k]!;
        }
        const dz = new Float32Array(C);
        for (let k = 0; k < C; k++) dz[k] = z[k]! / sum - (k === ds.y[idx]! ? 1 : 0);
        const dh = new Float32Array(hidden);
        for (let k = 0; k < C; k++) {
          grads[3]![k]! += dz[k]!;
          for (let j = 0; j < hidden; j++) {
            grads[2]![k * hidden + j]! += dz[k]! * h[j]!;
            dh[j]! += dz[k]! * w2[k * hidden + j]!;
          }
        }
        for (let j = 0; j < hidden; j++) {
          if (h[j]! <= 0) continue;
          grads[1]![j]! += dh[j]!;
          for (let i = 0; i < D; i++) grads[0]![j * D + i]! += dh[j]! * x[i]!;
        }
      }
      step++;
      const c1 = 1 - 0.9 ** step;
      const c2 = 1 - 0.999 ** step;
      for (let pi = 0; pi < params.length; pi++) {
        const p = params[pi]!;
        const g = grads[pi]!;
        for (let i = 0; i < p.length; i++) {
          const gi = g[i]! / bs + (pi % 2 === 0 ? 1e-5 * p[i]! : 0);
          m[pi]![i] = 0.9 * m[pi]![i]! + 0.1 * gi;
          v[pi]![i] = 0.999 * v[pi]![i]! + 0.001 * gi * gi;
          p[i]! -= (lr * (m[pi]![i]! / c1)) / (Math.sqrt(v[pi]![i]! / c2) + 1e-8);
        }
      }
    }
  }
  return { w1, b1, w2, b2, mean, std };
}

function quantise(net: Net, hidden: number): { b64: string; s1: number; s2: number; w1: Int8Array; w2: Int8Array } {
  const q = (w: Float32Array): { q: Int8Array; s: number } => {
    let max = 0;
    for (const v of w) max = Math.max(max, Math.abs(v));
    const s = max / 127;
    return { q: Int8Array.from(w, (v) => Math.round(v / s)), s };
  };
  const a = q(net.w1);
  const b = q(net.w2);
  const pad = (4 - ((a.q.length + b.q.length) % 4)) % 4;
  const floats = Float32Array.from([...net.b1, ...net.b2, ...net.mean, ...net.std]);
  const buf = Buffer.concat([Buffer.from(a.q.buffer), Buffer.from(b.q.buffer), Buffer.alloc(pad), Buffer.from(floats.buffer)]);
  void hidden;
  return { b64: buf.toString('base64'), s1: a.s, s2: b.s, w1: a.q, w2: b.q };
}

const say = (msg: string, ...more: string[]): void => void process.stdout.write([msg, ...more].join(' ') + '\n');

async function main(): Promise<void> {
  const t0 = Date.now();
  const rendered = await renderAll();
  say(`rendered ${rendered.length} glyph images in ${Date.now() - t0} ms`);
  const trainGlyphs = rendered.filter((g) => !HELD_OUT.has(g.font));
  const valGlyphs = rendered.filter((g) => HELD_OUT.has(g.font) || g.font === 'shape' || g.font === 'Bravura');
  const trainSet = build(trainGlyphs, PER_CLASS, 11);
  const valSet = build(valGlyphs, 120, 77);
  say(`train ${trainSet.x.length} validation (unseen fonts) ${valSet.x.length}`);
  const { mlpPredict, decodeWeights } = await import('../../src/chordsheet/mlp.ts');
  const evalNet = (net: Net, set: Dataset): { acc: number; confusions: string[] } => {
    const qn = quantise(net, HIDDEN);
    const m = decodeWeights(qn.b64, { inputs: FEATURE_LENGTH, hidden: HIDDEN, classes: GLYPH_CLASSES, s1: qn.s1, s2: qn.s2 });
    let ok = 0;
    const conf = new Map<string, number>();
    set.x.forEach((x, i) => {
      const p = mlpPredict(m, x);
      let b = 0;
      for (let k = 1; k < p.length; k++) if (p[k]! > p[b]!) b = k;
      if (b === set.y[i]) ok++;
      else conf.set(`${GLYPH_CLASSES[set.y[i]!]}->${GLYPH_CLASSES[b]}`, (conf.get(`${GLYPH_CLASSES[set.y[i]!]}->${GLYPH_CLASSES[b]}`) ?? 0) + 1);
    });
    return { acc: ok / set.x.length, confusions: [...conf].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v}`) };
  };
  const net = train(trainSet, HIDDEN, 30, 5);
  const val = evalNet(net, valSet);
  say(`quantised accuracy: train ${(evalNet(net, trainSet).acc * 100).toFixed(1)}%  unseen fonts ${(val.acc * 100).toFixed(1)}%`);
  say('top confusions on unseen fonts:', val.confusions.join(' '));
  if (WRITE) {
    // Final model: all fonts.
    const all = build(rendered, PER_CLASS, 11);
    const full = train(all, HIDDEN, 30, 5);
    const qn = quantise(full, HIDDEN);
    const src = `// Generated by tools/chordsheet/train-glyphs.ts. Do not edit.\n// Glyph classifier weights: int8 layers, ${HIDDEN} hidden units, trained on rasterised fonts (no page images).\nexport const GLYPH_MODEL_SPEC = {\n  inputs: ${FEATURE_LENGTH},\n  hidden: ${HIDDEN},\n  classes: ${JSON.stringify(GLYPH_CLASSES)},\n  s1: ${qn.s1},\n  s2: ${qn.s2},\n} as const;\n\nexport const GLYPH_MODEL_B64 =\n  '${qn.b64}';\n`;
    writeFileSync('src/chordsheet/glyph-model.generated.ts', src);
    say(`wrote src/chordsheet/glyph-model.generated.ts (${(src.length / 1000).toFixed(0)} KB source)`);
  }
}

await main();
