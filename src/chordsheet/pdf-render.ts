/**
 * pdf.js fallback for PDFs that are not one JPEG per page (vector lead sheets, other scan formats). Loaded on demand:
 * `import('pdfjs-dist')` and its worker are separate lazy files that exist only when this module is reached.
 * Not wired: the JPEG 2000 and JBIG2 decoders (WebAssembly) and the standard font files, so a PDF that needs them renders
 * without those images or fonts. No network access happens here: the worker comes from the app's own assets.
 */
/// <reference path="./assets.d.ts" />
import { rgbaToGray } from './gray.ts';
import type { PageImage } from './types.ts';

/** Long side of a rendered page in pixels: about 300 dpi for a letter page, close to a phone photo. */
const TARGET_LONG_SIDE = 3000;

export async function renderPdfPages(bytes: Uint8Array): Promise<PageImage[]> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  // pdf.js transfers the buffer it is given, so hand it a copy.
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const pages: PageImage[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = TARGET_LONG_SIDE / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('No 2D canvas to render the PDF.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const display = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the page.'))), 'image/png'));
      pages.push({
        index: n - 1,
        width: canvas.width,
        height: canvas.height,
        gray: { width: canvas.width, height: canvas.height, data: rgbaToGray(rgba, canvas.width, canvas.height) },
        display,
        source: 'pdfjs',
      });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return pages;
}
