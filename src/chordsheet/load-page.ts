/**
 * Input: a PDF or a photo becomes pages of grey pixels plus a picture to show. Browser-only (createImageBitmap, canvas).
 * A PDF that is just one embedded JPEG per page uses that JPEG at full resolution; any other PDF goes through pdf.js,
 * which is imported only then.
 */
import { rgbaToGray } from './gray.ts';
import { extractEmbeddedJpegs } from './pdf-images.ts';
import type { PageImage } from './types.ts';

export type LoadErrorCode = 'unsupported' | 'decode-failed' | 'pdf-failed';

export class LoadPageError extends Error {
  constructor(
    readonly code: LoadErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LoadPageError';
  }
}

export interface LoadOptions {
  /** Longest side kept, in pixels. Larger photos are scaled down (default 3600). */
  readonly maxLongSide?: number;
}

type Kind = 'pdf' | 'jpeg' | 'png' | 'webp' | 'heic' | 'unknown';

/** File type by its first bytes (the extension and the MIME type of an upload are often wrong). */
export function sniffKind(head: Uint8Array): Kind {
  const s = (a: number, b: number): string => String.fromCharCode(...head.subarray(a, b));
  if (s(0, 5) === '%PDF-') return 'pdf';
  if (head[0] === 0xff && head[1] === 0xd8) return 'jpeg';
  if (head[0] === 0x89 && s(1, 4) === 'PNG') return 'png';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return 'webp';
  if (s(4, 8) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1|heim|heis)/.test(s(8, 12))) return 'heic';
  return 'unknown';
}

const MIME: Record<Kind, string> = { pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', unknown: '' };

interface Decoded {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  release(): void;
}

/**
 * The picture's pixels with the photo's orientation applied. `createImageBitmap` first; an engine that refuses it or its
 * `from-image` option (WebKit before version 17, which iOS 15 and 16 still run) gets the picture element instead, which
 * applies the orientation itself. Rejects with LoadPageError.
 */
async function decodeImage(blob: Blob): Promise<Decoded> {
  try {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  } catch {
    // fall through to the picture element
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.naturalWidth < 1 || img.naturalHeight < 1) throw new Error('empty picture');
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => undefined };
  } catch {
    throw new LoadPageError('decode-failed', 'This browser could not read that picture.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Decodes an image file to a page; `source` says where the bytes came from. */
export async function decodePageImage(blob: Blob, index: number, source: PageImage['source'], maxLongSide: number): Promise<PageImage> {
  const bitmap = await decodeImage(blob);
  const scale = Math.min(1, maxLongSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new LoadPageError('decode-failed', 'No 2D canvas to read the picture.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap.source, 0, 0, width, height);
  bitmap.release();
  const gray = { width, height, data: rgbaToGray(ctx.getImageData(0, 0, width, height).data, width, height) };
  // The original file can be shown as it is when nothing was scaled (the browser applies the same photo orientation).
  const display =
    scale === 1 && /^image\/(jpeg|png|webp)$/.test(blob.type)
      ? blob
      : await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new LoadPageError('decode-failed', 'Could not encode the page.'))), 'image/jpeg', 0.92));
  return { index, width, height, gray, display, source };
}

/** Pages of an uploaded file, in order. Rejects with LoadPageError. */
export async function loadPage(file: Blob, options: LoadOptions = {}): Promise<PageImage[]> {
  const maxLongSide = options.maxLongSide ?? 3600;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffKind(bytes.subarray(0, 16));
  if (kind === 'unknown') throw new LoadPageError('unsupported', 'That file is not a PDF, JPEG, PNG or WebP picture.');
  if (kind === 'pdf') {
    const jpegs = extractEmbeddedJpegs(bytes);
    if (jpegs) {
      const pages: PageImage[] = [];
      for (const [i, p] of jpegs.entries()) pages.push(await decodePageImage(new Blob([p.jpeg as BlobPart], { type: MIME.jpeg }), i, 'embedded-jpeg', maxLongSide));
      return pages;
    }
    try {
      const { renderPdfPages } = await import('./pdf-render.ts');
      return await renderPdfPages(bytes);
    } catch (err) {
      if (err instanceof LoadPageError) throw err;
      throw new LoadPageError('pdf-failed', 'That PDF could not be opened.');
    }
  }
  try {
    return [await decodePageImage(new Blob([bytes as BlobPart], { type: MIME[kind] }), 0, 'image', maxLongSide)];
  } catch (err) {
    if (kind === 'heic' && err instanceof LoadPageError) throw new LoadPageError('unsupported', 'This browser cannot read HEIC photos. Save the photo as JPEG and try again.');
    throw err;
  }
}
