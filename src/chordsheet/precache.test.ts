// The page reader is a lazy feature: its chunks, its worker and pdf.js must stay out of the service worker's install step
// (the hashed-assets route caches them the first time the section opens). Uses the build's own glob settings.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getManifest } from 'workbox-build';
import { afterAll, describe, expect, it } from 'vitest';
import { precacheIgnores } from '../../vite.config.ts';

// The install step's globs, read from the config text the way strategies.test.ts does.
const config = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
const precachePatterns = [...(/globPatterns:\s*\[([^\]]*)\]/.exec(config)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((g) => g[1]!);

const files = [
  'index.html',
  'manifest.webmanifest',
  'assets/index-AbC123.js',
  'assets/index-AbC123.css',
  'assets/home-Zz9.js',
  'assets/native-Q1.js',
  'assets/chordsheet-index-yIr1buRe.js',
  'assets/chordsheet-pdf-render-CNECDPXg.js',
  'assets/pdfjs-pdf-cw1Hyvxx.js',
  'assets/pdfjs-pdf.worker.min-BpDg4Ulg.js',
  'assets/reader.worker-BgLAij0n.js',
  'assets/pdf.worker.min-CIqJB0yW.mjs',
  'corpus/v1/index.json',
];

const dir = mkdtempSync(join(tmpdir(), 'precache-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('service worker precache list', () => {
  it('holds the app shell and leaves the page reader, its worker and pdf.js to the run-time cache', async () => {
    expect(precachePatterns.length).toBeGreaterThan(0);
    for (const f of files) {
      mkdirSync(join(dir, f, '..'), { recursive: true });
      writeFileSync(join(dir, f), 'x');
    }
    const { manifestEntries, warnings } = await getManifest({ globDirectory: dir, globPatterns: precachePatterns, globIgnores: precacheIgnores });
    expect(warnings).toEqual([]);
    expect(manifestEntries.map((e) => (typeof e === 'string' ? e : e.url)).sort()).toEqual(['assets/home-Zz9.js', 'assets/index-AbC123.css', 'assets/index-AbC123.js', 'index.html', 'manifest.webmanifest']);
  });

  it('keeps every file the reader loads under assets/, where the service worker caches it on first use', () => {
    // The route table treats `assets/` as cache-first (policy.ts): the files the ignore list names are all under it.
    for (const pattern of precacheIgnores.filter((p) => /chordsheet|pdfjs|reader/.test(p))) expect(pattern.startsWith('assets/')).toBe(true);
  });
});
