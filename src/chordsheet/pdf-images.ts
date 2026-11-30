/**
 * A tiny PDF reader for the common case: a scan or phone photo saved as a PDF, where each page is one embedded JPEG
 * (DCTDecode). It returns those JPEG streams untouched, so the page keeps its full resolution and nothing is re-rendered.
 * Anything it does not understand (object streams, encryption, rotation, several or non-JPEG images, vector content)
 * returns null and the caller falls back to pdf.js. Pure: bytes in, bytes out.
 */

export interface EmbeddedJpegPage {
  /** The JPEG file bytes of the page's only image. */
  readonly jpeg: Uint8Array;
  readonly width: number;
  readonly height: number;
}

interface PdfObject {
  readonly dict: string;
  /** Offset of the stream data, or -1 for an object without a stream. */
  readonly streamStart: number;
  readonly streamEnd: number;
}

const latin1 = (bytes: Uint8Array, from = 0, to = bytes.length): string => {
  let s = '';
  for (let i = from; i < to; i += 8192) s += String.fromCharCode(...bytes.subarray(i, Math.min(to, i + 8192)));
  return s;
};

function indexOf(bytes: Uint8Array, needle: string, from: number): number {
  const n = needle.length;
  outer: for (let i = from; i <= bytes.length - n; i++) {
    for (let k = 0; k < n; k++) if (bytes[i + k] !== needle.charCodeAt(k)) continue outer;
    return i;
  }
  return -1;
}

/** Objects of the file by number. Streams are located, not read. */
function scanObjects(bytes: Uint8Array): Map<number, PdfObject> {
  const text = latin1(bytes);
  const out = new Map<number, PdfObject>();
  const re = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const num = Number(m[1]);
    const start = m.index + m[0].length;
    // The dictionary ends at "stream" or "endobj", whichever comes first (binary data never starts before "stream").
    const sIdx = text.indexOf('stream', start);
    const eIdx = text.indexOf('endobj', start);
    const hasStream = sIdx >= 0 && (eIdx < 0 || sIdx < eIdx) && /^stream\r?\n/.test(text.slice(sIdx, sIdx + 8));
    const dictEnd = hasStream ? sIdx : eIdx < 0 ? text.length : eIdx;
    const dict = text.slice(start, dictEnd);
    if (!hasStream) {
      out.set(num, { dict, streamStart: -1, streamEnd: -1 });
      continue;
    }
    const dataStart = sIdx + (text[sIdx + 6] === '\r' ? 8 : 7);
    const lenMatch = /\/Length\s+(\d+)(?:\s+(\d+)\s+R)?/.exec(dict);
    let len = -1;
    if (lenMatch && lenMatch[2] === undefined) len = Number(lenMatch[1]);
    else if (lenMatch) {
      const ref = out.get(Number(lenMatch[1]));
      const v = ref ? /^\s*(\d+)\s*$/.exec(ref.dict) : null;
      if (v) len = Number(v[1]);
    }
    let dataEnd = len >= 0 ? dataStart + len : -1;
    if (dataEnd < 0 || !/^\s*endstream/.test(text.slice(dataEnd, dataEnd + 12))) {
      // No usable /Length (a reference to an object further on): the data runs to the keyword, minus the line end before it.
      dataEnd = indexOf(bytes, 'endstream', dataStart);
      if (dataEnd >= 0 && bytes[dataEnd - 1] === 0x0a) dataEnd--;
      if (dataEnd >= 0 && bytes[dataEnd - 1] === 0x0d) dataEnd--;
    }
    if (dataEnd < 0) continue;
    out.set(num, { dict, streamStart: dataStart, streamEnd: dataEnd });
    re.lastIndex = dataEnd;
  }
  return out;
}

const refsIn = (s: string): number[] => [...s.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));

/** Page object numbers in reading order, following /Pages and /Kids. */
function pageOrder(objects: Map<number, PdfObject>, bytes: Uint8Array): number[] | null {
  const trailer = latin1(bytes, Math.max(0, bytes.length - 2048));
  const rootRef = [...trailer.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)].pop();
  let rootObj: PdfObject | undefined;
  if (rootRef) rootObj = objects.get(Number(rootRef[1]));
  else rootObj = [...objects.values()].find((o) => /\/Type\s*\/Catalog/.test(o.dict));
  const pagesRef = rootObj ? /\/Pages\s+(\d+)\s+\d+\s+R/.exec(rootObj.dict) : null;
  if (!pagesRef) return null;
  const pages: number[] = [];
  const visit = (num: number, depth: number): boolean => {
    const o = objects.get(num);
    if (!o || depth > 16) return false;
    if (/\/Type\s*\/Pages\b/.test(o.dict)) {
      const kids = /\/Kids\s*\[([^\]]*)\]/.exec(o.dict);
      return kids !== null && refsIn(kids[1]!).every((k) => visit(k, depth + 1));
    }
    pages.push(num);
    return true;
  };
  return visit(Number(pagesRef[1]), 0) ? pages : null;
}

/** Every page as its one embedded JPEG, or null when the file is anything else. */
export function extractEmbeddedJpegs(bytes: Uint8Array): EmbeddedJpegPage[] | null {
  if (latin1(bytes, 0, 5) !== '%PDF-') return null;
  const objects = scanObjects(bytes);
  if ([...objects.values()].some((o) => /\/Type\s*\/(ObjStm|Encrypt)\b/.test(o.dict)) || /\/Encrypt\s/.test(latin1(bytes, Math.max(0, bytes.length - 2048)))) return null;
  const order = pageOrder(objects, bytes);
  if (!order || order.length === 0) return null;
  const result: EmbeddedJpegPage[] = [];
  for (const pageNum of order) {
    const page = objects.get(pageNum)!;
    if (/\/Rotate\s+(?!0\b)-?\d+/.test(page.dict)) return null;
    let resources = page.dict;
    const resRef = /\/Resources\s+(\d+)\s+\d+\s+R/.exec(page.dict);
    if (resRef) resources = objects.get(Number(resRef[1]))?.dict ?? '';
    const xo = /\/XObject\s*(?:<<([^>]*)>>|(\d+)\s+\d+\s+R)/.exec(resources);
    if (!xo) return null;
    const xdict = xo[1] ?? objects.get(Number(xo[2]))?.dict ?? '';
    const imageRefs = refsIn(xdict);
    if (imageRefs.length !== 1) return null;
    const img = objects.get(imageRefs[0]!);
    if (!img || img.streamStart < 0 || !/\/Subtype\s*\/Image\b/.test(img.dict)) return null;
    if (!/\/Filter\s*(?:\/DCTDecode|\[\s*\/DCTDecode\s*\])/.test(img.dict) || /\/(?:SMask|Mask|Decode)\b/.test(img.dict)) return null;
    if (!/\/ColorSpace\s*\/Device(?:RGB|Gray)\b/.test(img.dict)) return null;
    const w = Number(/\/Width\s+(\d+)/.exec(img.dict)?.[1] ?? 0);
    const h = Number(/\/Height\s+(\d+)/.exec(img.dict)?.[1] ?? 0);
    const box = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(page.dict);
    if (w < 600 || h < 600 || !box) return null;
    const bw = Math.abs(Number(box[3]) - Number(box[1]));
    const bh = Math.abs(Number(box[4]) - Number(box[2]));
    // The image must be the page: same shape as the media box (a logo or a background texture is not).
    if (bw <= 0 || bh <= 0 || Math.abs(w / h - bw / bh) > 0.08 * (bw / bh)) return null;
    const jpeg = bytes.slice(img.streamStart, img.streamEnd);
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
    result.push({ jpeg, width: w, height: h });
  }
  return result;
}
