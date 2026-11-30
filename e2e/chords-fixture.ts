// A generated lead-sheet page for the Guitar chords specs: seeded random symbols in repo fonts, drawn by tools/chordsheet.
// Nothing here comes from a real sheet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser } from '@playwright/test';
import { FIXTURE_STYLES, fixtureFontData } from '../tools/chordsheet/fixture-fonts.ts';
import { FIXTURE_SCRIPT } from '../tools/chordsheet/fixture-script.ts';
import { planPage } from '../tools/chordsheet/page-plan.ts';

export interface GeneratedPage {
  /** A JPEG on disk, ready for `setInputFiles`. */
  path: string;
  /** How many chord symbols the generator drew. */
  symbols: number;
}

/** Draws fixture style `styleIndex` in a throwaway page of `browser` and writes it as a JPEG under test-results/. */
export async function generatedPage(browser: Browser, styleIndex = 0): Promise<GeneratedPage> {
  const style = FIXTURE_STYLES[styleIndex]!;
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.evaluate(FIXTURE_SCRIPT);
    for (const f of fixtureFontData()) {
      await page.evaluate(([n, b, w]) => (window as unknown as { loadFont(n: string, b: string, w: string): Promise<void> }).loadFont(n!, b!, w!), [f.name, f.b64, f.weight] as const);
    }
    const plan = planPage({ seed: style.seed, width: style.width });
    const made = await page.evaluate(
      async ([p, s]) => {
        const r = await (window as unknown as { makePage(p: unknown, s: unknown): Promise<{ blob: Blob; truth: unknown[] }> }).makePage(p, s);
        const buf = new Uint8Array(await r.blob.arrayBuffer());
        let bin = '';
        for (let k = 0; k < buf.length; k += 8192) bin += String.fromCharCode(...buf.subarray(k, k + 8192));
        return { b64: btoa(bin), symbols: r.truth.length };
      },
      [plan, style] as const,
    );
    const dir = join(process.cwd(), 'test-results', 'chords-e2e');
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `generated-page-${styleIndex}.jpg`);
    writeFileSync(path, Buffer.from(made.b64, 'base64'));
    return { path, symbols: made.symbols };
  } finally {
    await ctx.close();
  }
}
