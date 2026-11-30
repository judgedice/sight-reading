// Page-side harness: the real loader, the real worker client and the generated page painter (tools/chordsheet).
import { createPageReader, loadPage, ReadCancelled } from '../../src/chordsheet/index.ts';
import type { PageImage, PageReading, ReadProgress } from '../../src/chordsheet/index.ts';

interface Truth {
  systemIndex: number;
  text: string;
  box: { x: number; y: number; w: number; h: number };
}
interface MadePage {
  blob: Blob;
  truth: Truth[];
}
type Maker = (plan: unknown, style: unknown) => Promise<MadePage>;

const w = window as unknown as {
  makePage: Maker;
  __workerCode: string;
  chordsheetTest: unknown;
};

const workerUrl = (): string => URL.createObjectURL(new Blob([w.__workerCode], { type: 'text/javascript' }));
const reader = createPageReader({ createWorker: () => new Worker(workerUrl(), { type: 'module' }) as never });

async function toPage(file: Blob): Promise<PageImage> {
  const pages = await loadPage(file);
  return pages[0]!;
}

w.chordsheetTest = {
  /** Paints a page, loads it like an upload and reads it in the worker. */
  async run(plan: unknown, style: unknown): Promise<{ truth: Truth[]; reading: PageReading; progress: ReadProgress[]; source: string; loadMs: number; readMs: number; size: [number, number] }> {
    const made = await w.makePage(plan, style);
    const t0 = performance.now();
    const page = await toPage(new File([made.blob], 'page.jpg', { type: 'image/jpeg' }));
    const t1 = performance.now();
    const progress: ReadProgress[] = [];
    const reading = await reader.read(page, { onProgress: (p) => progress.push(p) });
    // Boxes are in the loaded page's pixels; a photo larger than the loader's limit is scaled, so scale the truth too.
    const k = page.width / (plan as { width: number }).width;
    const truth = made.truth.map((t) => ({ ...t, box: { x: t.box.x * k, y: t.box.y * k, w: t.box.w * k, h: t.box.h * k } }));
    return { truth, reading, progress, source: page.source, loadMs: t1 - t0, readMs: performance.now() - t1, size: [page.width, page.height] };
  },
  /** Any uploaded file (bytes as base64): the same path a person's upload takes. */
  async readFile(b64: string, name: string, type: string): Promise<{ source: string; width: number; height: number; reading: PageReading; loadMs: number; readMs: number }> {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const t0 = performance.now();
    const page = await toPage(new File([bytes], name, { type }));
    const t1 = performance.now();
    const reading = await reader.read(page);
    return { source: page.source, width: page.width, height: page.height, reading, loadMs: t1 - t0, readMs: performance.now() - t1 };
  },
  /** Starts a read, aborts it, and reports what happened; then reads again to show the reader recovers. */
  async cancel(plan: unknown, style: unknown): Promise<{ cancelled: boolean; name: string; nextOk: boolean; items: number }> {
    const made = await w.makePage(plan, style);
    const page = await toPage(new File([made.blob], 'page.jpg', { type: 'image/jpeg' }));
    const ctl = new AbortController();
    const first = reader.read(page, { signal: ctl.signal });
    ctl.abort();
    let name = '';
    let cancelled = false;
    try {
      await first;
    } catch (e) {
      cancelled = e instanceof ReadCancelled;
      name = (e as Error).name;
    }
    const next = await reader.read(page);
    return { cancelled, name, nextOk: next.systems.length > 0, items: next.items.length };
  },
  /** Wraps a painted page in a one-JPEG PDF (what a phone scanner app writes) and loads it. */
  async pdfEmbedded(plan: unknown, style: unknown): Promise<{ source: string; width: number; height: number; pages: number }> {
    const made = await w.makePage(plan, style);
    const jpeg = new Uint8Array(await made.blob.arrayBuffer());
    const bmp = await createImageBitmap(made.blob);
    const pdf = onePagePdf(jpeg, bmp.width, bmp.height);
    const pages = await loadPage(new File([pdf as BlobPart], 'scan.pdf', { type: 'application/pdf' }));
    return { source: pages[0]!.source, width: pages[0]!.width, height: pages[0]!.height, pages: pages.length };
  },
  /** A vector PDF (no embedded picture): goes through the pdf.js fallback. */
  async pdfVector(): Promise<{ source: string; width: number; height: number; dark: number }> {
    const content = 'BT /F1 40 Tf 100 600 Td (Cmaj7  G7  Am) Tj ET 2 w 100 500 m 500 500 l S';
    const parts = [
      '%PDF-1.4\n',
      '1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n',
      '2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n',
      '3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>\nendobj\n',
      `4 0 obj\n<</Length ${content.length}>>\nstream\n${content}\nendstream\nendobj\n`,
      '5 0 obj\n<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>\nendobj\n',
      'trailer\n<</Root 1 0 R/Size 6>>\n%%EOF\n',
    ];
    const pages = await loadPage(new File([parts.join('')], 'vector.pdf', { type: 'application/pdf' }));
    const g = pages[0]!.gray.data;
    let dark = 0;
    for (let i = 0; i < g.length; i++) if (g[i]! < 128) dark++;
    return { source: pages[0]!.source, width: pages[0]!.width, height: pages[0]!.height, dark };
  },
};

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
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
