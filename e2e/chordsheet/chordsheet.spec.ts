// Page reader end to end on generated pages: the real loader (JPEG decode), the real worker, the real guitar grammar.
// Pages come from tools/chordsheet (seeded progressions in Inter and Source Serif 4, rotation, blur, noise, JPEG quality).
// The accuracy floors below were set from measured results (the run prints them) with a margin; do not lower them to make a change pass.
import { expect, test, type Page } from '@playwright/test';
import { FIXTURE_STYLES } from '../../tools/chordsheet/fixture-fonts.ts';
import { guitarGrammar } from '../../src/chordsheet/guitar-grammar.ts';
import { planPage } from '../../tools/chordsheet/page-plan.ts';
import { openChordsheetPage } from './page.ts';

test.skip(process.env['E2E_CHORDSHEET'] !== '1', 'run with -c e2e/chordsheet/playwright.chordsheet.config.ts');

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Item {
  systemIndex: number;
  barIndex: number | null;
  box: Box;
  raw: string;
  chosen: string | null;
  suggestions: { display: string; score: number }[];
  confidence: number;
}
interface RunResult {
  truth: { systemIndex: number; text: string; box: Box }[];
  reading: { items: Item[]; systems: { index: number; band: Box; barlines: number[] }[]; skewDegrees: number; candidateCount: number; timings: Record<string, number> };
  progress: { stage: string; fraction: number }[];
  source: string;
  loadMs: number;
  readMs: number;
}
interface Api {
  run(plan: unknown, style: unknown): Promise<RunResult>;
  cancel(plan: unknown, style: unknown): Promise<{ cancelled: boolean; name: string; nextOk: boolean; items: number }>;
  pdfEmbedded(plan: unknown, style: unknown): Promise<{ source: string; width: number; height: number; pages: number }>;
  pdfVector(): Promise<{ source: string; width: number; height: number; dark: number }>;
}
const api = (page: Page): { call<K extends keyof Api>(k: K, ...a: Parameters<Api[K]>): Promise<Awaited<ReturnType<Api[K]>>> } => ({
  call: (k, ...a) => page.evaluate(([key, args]) => ((window as unknown as { chordsheetTest: Record<string, (...x: unknown[]) => unknown> }).chordsheetTest[key as string]!(...(args as unknown[]))) as never, [k, a] as const) as never,
});

/** Same chord, whatever the spelling: "Edim" and "E°", "EΔ7" and "EΔ". */
const norm = (s: string): string => guitarGrammar.canonical?.(s.replace(/\.$/, '')) ?? s;
const centre = (b: Box): { x: number; y: number } => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

function score(r: RunResult): { total: number; found: number; top1: number; top3: number; flaggedWrong: number; wrongUnflagged: number; extra: number } {
  const used = new Set<Item>();
  let found = 0;
  let top1 = 0;
  let top3 = 0;
  let wrongUnflagged = 0;
  let flaggedWrong = 0;
  for (const t of r.truth) {
    const tc = centre(t.box);
    const hit = r.reading.items
      .filter((it) => !used.has(it) && it.systemIndex === t.systemIndex && Math.abs(centre(it.box).x - tc.x) < Math.max(10, t.box.w * 0.5) && Math.abs(centre(it.box).y - tc.y) < Math.max(12, t.box.h))
      .sort((a, b) => Math.abs(centre(a.box).x - tc.x) - Math.abs(centre(b.box).x - tc.x))[0];
    if (!hit) continue;
    used.add(hit);
    found++;
    const ok1 = hit.chosen !== null && norm(hit.chosen) === norm(t.text);
    const ok3 = hit.suggestions.slice(0, 3).some((s) => norm(s.display) === norm(t.text));
    if (ok1) top1++;
    if (ok1 || ok3) top3++;
    if (!ok1) {
      if (hit.confidence < 0.6) flaggedWrong++;
      else wrongUnflagged++;
    }
  }
  return { total: r.truth.length, found, top1, top3, flaggedWrong, wrongUnflagged, extra: r.reading.items.length - used.size };
}

// Per page, the worst measured page (1200 px wide, soft, JPEG 0.6): found 100%, exact 71%, in top 3 89%; best 100% each.
// Wrong readings must be flagged: none was unflagged in any measured page.
const FLOORS = { found: 0.95, top1: 0.68, top3: 0.82, wrongUnflagged: 0.04 };

for (const style of FIXTURE_STYLES) {
  test(`reads generated lead sheet: ${style.name}`, async ({ page }) => {
    await openChordsheetPage(page);
    const plan = planPage({ seed: style.seed, width: style.width });
    const r = await api(page).call('run', plan, style);
    const s = score(r);
    const line = `${style.name}: ${s.total} symbols, found ${s.found}, exact ${s.top1}, in top 3 ${s.top3}, wrong and unflagged ${s.wrongUnflagged}, extra items ${s.extra}, skew ${r.reading.skewDegrees}, load ${Math.round(r.loadMs)} ms, read ${Math.round(r.readMs)} ms`;
    test.info().annotations.push({ type: 'measured', description: line });
    process.stdout.write(`${line}\n`);
    expect(r.source).toBe('image');
    expect(r.reading.systems).toHaveLength(plan.systems.length);
    expect(s.found / s.total).toBeGreaterThanOrEqual(FLOORS.found);
    expect(s.top1 / s.total).toBeGreaterThanOrEqual(FLOORS.top1);
    expect(s.top3 / s.total).toBeGreaterThanOrEqual(FLOORS.top3);
    expect(s.wrongUnflagged / s.total).toBeLessThanOrEqual(FLOORS.wrongUnflagged);
    expect(s.extra).toBeLessThanOrEqual(3);
    // Progress runs from the first stage to done, in order, and items come out in reading order.
    expect(r.progress[0]!.fraction).toBeLessThanOrEqual(0.05);
    expect(r.progress.at(-1)).toEqual({ stage: 'done', fraction: 1 });
    expect(r.progress.map((p) => p.fraction)).toEqual([...r.progress.map((p) => p.fraction)].sort((a, b) => a - b));
    const order = r.reading.items.map((i) => [i.systemIndex, i.box.x]);
    expect(order).toEqual([...order].sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!));
  });
}

test('items carry the bar they sit in and a flag for doubtful readings', async ({ page }) => {
  await openChordsheetPage(page);
  const style = FIXTURE_STYLES[1]!;
  const r = await api(page).call('run', planPage({ seed: style.seed, width: style.width }), style);
  expect(r.reading.items.every((i) => i.barIndex !== null && i.barIndex >= 0 && i.barIndex <= 3)).toBe(true);
  // Items with a doubtful reading are the only ones allowed to lack a chosen symbol.
  expect(r.reading.items.filter((i) => i.chosen === null).every((i) => i.confidence < 0.6)).toBe(true);
});

test('cancelling stops the read, and the reader works again afterwards', async ({ page }) => {
  await openChordsheetPage(page);
  const style = FIXTURE_STYLES[1]!;
  const res = await api(page).call('cancel', planPage({ seed: style.seed, width: style.width }), style);
  expect(res.cancelled).toBe(true);
  expect(res.name).toBe('ReadCancelled');
  expect(res.nextOk).toBe(true);
  expect(res.items).toBeGreaterThan(5);
});

test('a PDF that is one embedded JPEG is used at full resolution without rendering', async ({ page }) => {
  await openChordsheetPage(page);
  const style = FIXTURE_STYLES[0]!;
  const res = await api(page).call('pdfEmbedded', planPage({ seed: style.seed, width: style.width }), style);
  expect(res).toEqual({ source: 'embedded-jpeg', width: style.width, height: Math.round(style.width * 1.414), pages: 1 });
});

test('any other PDF is rendered by pdf.js, loaded on demand', async ({ page }) => {
  await openChordsheetPage(page);
  const res = await api(page).call('pdfVector');
  expect(res.source).toBe('pdfjs');
  expect(Math.max(res.width, res.height)).toBe(3000);
  expect(res.dark).toBeGreaterThan(1000);
});
