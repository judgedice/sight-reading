import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, type Plugin } from 'esbuild';
import type { Page } from '@playwright/test';
import { fixtureFontData } from '../../tools/chordsheet/fixture-fonts.ts';
import { FIXTURE_SCRIPT } from '../../tools/chordsheet/fixture-script.ts';

const ROOT = process.cwd();
export const ORIGIN = 'http://localhost:4599';
export const PDF_WORKER_URL = `${ORIGIN}/__pdf.worker.mjs`;
let cache: { entry: string; worker: string } | null = null;

/** `x?url` imports (Vite asset URLs) point at a path the test page serves from node_modules. */
const urlStub: Plugin = {
  name: 'url-stub',
  setup(b) {
    b.onResolve({ filter: /\?url$/ }, (a) => ({ path: a.path, namespace: 'url-stub' }));
    b.onLoad({ filter: /.*/, namespace: 'url-stub' }, () => ({ contents: `export default ${JSON.stringify(PDF_WORKER_URL)};`, loader: 'js' }));
  },
};

async function bundle(file: string, format: 'iife' | 'esm'): Promise<string> {
  const out = await build({ entryPoints: [join(ROOT, file)], bundle: true, write: false, format, platform: 'browser', target: 'es2022', logLevel: 'silent', plugins: [urlStub] });
  return out.outputFiles[0]!.text;
}

export async function openChordsheetPage(page: Page): Promise<void> {
  cache ??= { entry: await bundle('e2e/chordsheet/entry.ts', 'iife'), worker: await bundle('src/chordsheet/reader.worker.ts', 'iife') };
  await page.route(`${ORIGIN}/**`, (route) => {
    if (route.request().url() === PDF_WORKER_URL) {
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: readFileSync(join(ROOT, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs')) });
    }
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' });
  });
  await page.goto(`${ORIGIN}/`);
  await page.evaluate((code) => {
    (window as unknown as { __workerCode: string }).__workerCode = code;
  }, cache.worker);
  await page.addScriptTag({ content: FIXTURE_SCRIPT });
  for (const f of fixtureFontData()) {
    await page.evaluate(([n, b, w]) => (window as unknown as { loadFont(n: string, b: string, w: string): Promise<void> }).loadFont(n!, b!, w!), [f.name, f.b64, f.weight] as const);
  }
  await page.addScriptTag({ content: cache.entry });
}
