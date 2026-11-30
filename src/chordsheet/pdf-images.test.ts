import { describe, expect, it } from 'vitest';
import { extractEmbeddedJpegs } from './pdf-images.ts';

const enc = new TextEncoder();
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);

interface Spec {
  imageDict?: string;
  pageExtra?: string;
  mediaBox?: string;
  indirectLength?: boolean;
  extraFilter?: string;
}

function pdfWith(spec: Spec = {}): Uint8Array {
  const parts: (string | Uint8Array)[] = [];
  const mb = spec.mediaBox ?? '[0 0 600 800]';
  parts.push('%PDF-1.4\n%âã\n');
  parts.push('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
  parts.push('2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n');
  parts.push(`3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox ${mb} ${spec.pageExtra ?? ''}/Resources<</XObject<</Im0 5 0 R>>>>/Contents 4 0 R>>\nendobj\n`);
  parts.push('4 0 obj\n<</Length 10>>\nstream\nq /Im0 Do Q\nendstream\nendobj\n');
  const dict = spec.imageDict ?? '/Width 1200/Height 1600/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode';
  parts.push(`5 0 obj\n<</Type/XObject/Subtype/Image${dict}/Length ${spec.indirectLength ? '6 0 R' : JPEG.length}>>\nstream\n`);
  parts.push(JPEG);
  parts.push('\nendstream\nendobj\n');
  if (spec.indirectLength) parts.push(`6 0 obj\n${JPEG.length}\nendobj\n`);
  parts.push('trailer\n<</Root 1 0 R/Size 7>>\n%%EOF\n');
  const bytes = parts.map((p) => (typeof p === 'string' ? Uint8Array.from(p, (c) => c.charCodeAt(0)) : p));
  const out = new Uint8Array(bytes.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const b of bytes) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}

describe('extractEmbeddedJpegs', () => {
  it('returns the untouched JPEG of a one-image page', () => {
    const r = extractEmbeddedJpegs(pdfWith())!;
    expect(r).toHaveLength(1);
    expect(Array.from(r[0]!.jpeg)).toEqual(Array.from(JPEG));
    expect([r[0]!.width, r[0]!.height]).toEqual([1200, 1600]);
  });

  it('follows an indirect /Length', () => {
    expect(extractEmbeddedJpegs(pdfWith({ indirectLength: true }))![0]!.jpeg).toEqual(JPEG);
  });

  it.each([
    ['not a PDF', enc.encode('PK\u0003\u0004 not a pdf')],
    ['a rotated page', pdfWith({ pageExtra: '/Rotate 90 ' })],
    ['a Flate image', pdfWith({ imageDict: '/Width 1200/Height 1600/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode' })],
    ['a CMYK image', pdfWith({ imageDict: '/Width 1200/Height 1600/ColorSpace/DeviceCMYK/BitsPerComponent 8/Filter/DCTDecode' })],
    ['a masked image', pdfWith({ imageDict: '/Width 1200/Height 1600/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/SMask 9 0 R' })],
    ['a small image (a logo)', pdfWith({ imageDict: '/Width 300/Height 400/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode' })],
    ['an image with the wrong shape for the page', pdfWith({ mediaBox: '[0 0 800 600]' })],
  ])('returns null for %s, so the caller falls back to pdf.js', (_name, bytes) => {
    expect(extractEmbeddedJpegs(bytes)).toBeNull();
  });

  it('returns null for a PDF with object streams or encryption', () => {
    const base = new TextDecoder('latin1').decode(pdfWith());
    expect(extractEmbeddedJpegs(Uint8Array.from(base, (c) => c.charCodeAt(0)))).not.toBeNull();
    const enc1 = base.replace('trailer\n<<', 'trailer\n<</Encrypt 9 0 R ');
    expect(extractEmbeddedJpegs(Uint8Array.from(enc1, (c) => c.charCodeAt(0)))).toBeNull();
    const objstm = base.replace('1 0 obj', '8 0 obj\n<</Type/ObjStm/N 1>>\nendobj\n1 0 obj');
    expect(extractEmbeddedJpegs(Uint8Array.from(objstm, (c) => c.charCodeAt(0)))).toBeNull();
  });
});

describe('a real phone-scan PDF layout', () => {
  // A structure from an Office Lens style scan (hybrid cross-reference, fonts for the text layer, one big JPEG).
  it('is read when the page has fonts and an OCR layer beside the one image', () => {
    const text = [
      '%PDF-1.7\r\n',
      '1 0 obj\r\n<</Type/Catalog/Pages 2 0 R/Lang(en-US)>>\r\nendobj\r\n',
      '2 0 obj\r\n<</Type/Pages/Count 1/Kids[ 4 0 R] >>\r\nendobj\r\n',
      '4 0 obj\r\n<</Type/Page/Parent 2 0 R/Resources<</ExtGState<</GS5 5 0 R>>/Font<</F1 7 0 R>>/XObject<</Image17 17 0 R>>/ProcSet[/PDF/Text/ImageB/ImageC/ImageI] >>/MediaBox[ 0 0 599.91 805.09] /Contents 6 0 R>>\r\nendobj\r\n',
      '6 0 obj\r\n<</Filter/FlateDecode/Length 5>>\r\nstream\r\nabcde\r\nendstream\r\nendobj\r\n',
      `17 0 obj\r\n<</Type/XObject/Subtype/Image/Width 2108/Height 2829/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Interpolate true/Length ${JPEG.length}>>\r\nstream\r\n`,
    ].join('');
    const tail = '\r\nendstream\r\nendobj\r\ntrailer\r\n<</Size 26/Root 1 0 R>>\r\nstartxref\r\n0\r\n%%EOF';
    const bytes = new Uint8Array([...Uint8Array.from(text, (c) => c.charCodeAt(0)), ...JPEG, ...Uint8Array.from(tail, (c) => c.charCodeAt(0))]);
    const r = extractEmbeddedJpegs(bytes)!;
    expect(r[0]!.jpeg).toEqual(JPEG);
    expect(r[0]!.width).toBe(2108);
  });
});
