/**
 * Generated Guitar chords inputs for the native end-to-end test (the `chords` scenario of e2e-linux.mjs): one lead-sheet
 * page from tools/chordsheet (seeded symbols in the repo's fonts, nothing from a real sheet) as PNG and as JPEG, the same
 * JPEG wrapped in a one-image PDF (read without pdf.js), and a small text PDF (read through the pdf.js fallback).
 *   pnpm exec tsx tools/native/make-chord-fixtures.ts <out-dir>
 * Writes page.png, page.jpg, page-image.pdf, page-text.pdf and truth.json ({ style, width, height, truth }).
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_STYLES, fixtureFontData } from '../chordsheet/fixture-fonts.ts';
import { FIXTURE_SCRIPT } from '../chordsheet/fixture-script.ts';
import { planPage } from '../chordsheet/page-plan.ts';

const out = process.argv[2];
if (!out) throw new Error('usage: make-chord-fixtures.ts <out-dir>');
mkdirSync(out, { recursive: true });

/** Minimal PDF 1.4 with one page whose only content is the JPEG, as a phone scanner writes it. */
function onePagePdf(jpeg: Uint8Array, wPx: number, hPx: number): Uint8Array {
  const enc = new TextEncoder();
  const wPt = 595;
  const hPt = Math.round((595 * hPx) / wPx);
  const chunks: Uint8Array[] = [];
  const push = (s: string | Uint8Array): void => void chunks.push(typeof s === 'string' ? enc.encode(s) : s);
  push('%PDF-1.4\n');
  push('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
  push('2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n');
  push(`3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${wPt} ${hPt}]/Contents 4 0 R/Resources<</XObject<</Im0 5 0 R>>>>>>\nendobj\n`);
  const content = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im0 Do Q`;
  push(`4 0 obj\n<</Length ${content.length}>>\nstream\n${content}\nendstream\nendobj\n`);
  push(`5 0 obj\n<</Type/XObject/Subtype/Image/Width ${wPx}/Height ${hPx}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`);
  push(jpeg);
  push('\nendstream\nendobj\n');
  push('trailer\n<</Root 1 0 R/Size 6>>\n%%EOF\n');
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const bytes = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    bytes.set(c, o);
    o += c.length;
  }
  return bytes;
}

/** A vector PDF with text and no picture: only pdf.js can draw it. */
function textPdf(): string {
  const content = 'BT /F1 40 Tf 100 600 Td (Cmaj7  G7  Am  F) Tj ET 2 w 100 500 m 500 500 l S';
  return [
    '%PDF-1.4\n',
    '1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n',
    '2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n',
    '3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>\nendobj\n',
    `4 0 obj\n<</Length ${content.length}>>\nstream\n${content}\nendstream\nendobj\n`,
    '5 0 obj\n<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>\nendobj\n',
    'trailer\n<</Root 1 0 R/Size 6>>\n%%EOF\n',
  ].join('');
}

const style = FIXTURE_STYLES[0]!;
// The sandbox image has Chromium at /opt/pw-browsers; elsewhere (CI) Playwright's own download (`pnpm exec playwright install chromium`).
const executablePath = process.env['PW_CHROMIUM_PATH'] ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.evaluate(FIXTURE_SCRIPT);
  for (const f of fixtureFontData()) {
    await page.evaluate(([n, b, w]) => (window as unknown as { loadFont(n: string, b: string, w: string): Promise<void> }).loadFont(n!, b!, w!), [f.name, f.b64, f.weight] as const);
  }
  const plan = planPage({ seed: style.seed, width: style.width });
  const made = await page.evaluate(
    async ([p, s]) => {
      const r = await (window as unknown as { makePage(p: unknown, s: unknown): Promise<{ blob: Blob; truth: unknown }> }).makePage(p, s);
      const bmp = await createImageBitmap(r.blob);
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.getContext('2d')!.drawImage(bmp, 0, 0);
      const png = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
      const out: string[] = [];
      for (const blob of [r.blob, png]) {
        const buf = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let k = 0; k < buf.length; k += 8192) bin += String.fromCharCode(...buf.subarray(k, k + 8192));
        out.push(btoa(bin));
      }
      return { jpg: out[0]!, png: out[1]!, width: bmp.width, height: bmp.height, truth: r.truth };
    },
    [plan, style] as const,
  );
  const jpg = Buffer.from(made.jpg, 'base64');
  writeFileSync(join(out, 'page.jpg'), jpg);
  writeFileSync(join(out, 'page.png'), Buffer.from(made.png, 'base64'));
  writeFileSync(join(out, 'page-image.pdf'), onePagePdf(jpg, made.width, made.height));
  writeFileSync(join(out, 'page-text.pdf'), textPdf());
  writeFileSync(join(out, 'truth.json'), JSON.stringify({ style: style.name, width: made.width, height: made.height, truth: made.truth }));
  process.stdout.write(`${style.name}: ${(made.truth as unknown[]).length} symbols, ${made.width}x${made.height}\n`);
} finally {
  await browser.close();
}
