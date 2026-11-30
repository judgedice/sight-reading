/**
 * Renders synthetic lead-sheet pages in Chromium and writes them with their ground truth. No real score is involved:
 * the progressions are seeded random jazz symbols, the fonts are the repo's, and the staves are drawn.
 *   pnpm exec tsx tools/chordsheet/make-fixture.ts [out-dir]        (default: ./chordsheet-fixtures, not committed)
 * Writes page-<n>.jpg and page-<n>.json ({ style, truth }) for every style in fixture-fonts.ts.
 * The Playwright suite (e2e/chordsheet) paints the same pages in memory through the same script.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_STYLES, fixtureFontData } from './fixture-fonts.ts';
import { FIXTURE_SCRIPT } from './fixture-script.ts';
import { planPage } from './page-plan.ts';

const out = process.argv[2] ?? 'chordsheet-fixtures';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env['PW_CHROMIUM_PATH'] ?? '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');
await page.evaluate(FIXTURE_SCRIPT);
for (const f of fixtureFontData()) {
  await page.evaluate(([n, b, w]) => (window as unknown as { loadFont(n: string, b: string, w: string): Promise<void> }).loadFont(n!, b!, w!), [f.name, f.b64, f.weight] as const);
}
for (const [i, style] of FIXTURE_STYLES.entries()) {
  const plan = planPage({ seed: style.seed, width: style.width });
  const made = await page.evaluate(
    async ([p, s]) => {
      const r = await (window as unknown as { makePage(p: unknown, s: unknown): Promise<{ blob: Blob; truth: unknown }> }).makePage(p, s);
      const buf = new Uint8Array(await r.blob.arrayBuffer());
      let bin = '';
      for (let k = 0; k < buf.length; k += 8192) bin += String.fromCharCode(...buf.subarray(k, k + 8192));
      return { b64: btoa(bin), truth: r.truth };
    },
    [plan, style] as const,
  );
  writeFileSync(join(out, `page-${i}.jpg`), Buffer.from(made.b64, 'base64'));
  writeFileSync(join(out, `page-${i}.json`), JSON.stringify({ style, truth: made.truth }, null, 1));
  process.stdout.write(`page-${i}: ${style.name}, ${(made.truth as unknown[]).length} symbols\n`);
}
await browser.close();
