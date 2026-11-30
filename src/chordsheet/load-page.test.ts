// @vitest-environment jsdom
// The picture loader against a stubbed canvas: how big a canvas it asks for, and what it does when the engine's
// createImageBitmap refuses. iOS WebKit refuses canvases over 16 777 216 pixels (4096 x 4096); this file pins that the
// default 3600 px long side never gets near it, whatever shape the photo has.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodePageImage, LoadPageError } from './load-page.ts';

/** The most pixels one canvas may have in iOS WebKit (and Safari). */
const IOS_CANVAS_PIXELS = 16_777_216;

interface Made {
  width: number;
  height: number;
}
const canvases: Made[] = [];

function stubCanvas(): void {
  const real = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return real(tag);
    const c = {
      width: 0,
      height: 0,
      getContext: () => ({ fillStyle: '', fillRect: () => undefined, drawImage: () => undefined, getImageData: () => ({ data: new Uint8ClampedArray(c.width * c.height * 4) }) }),
      toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['x'], { type: 'image/jpeg' })),
    };
    canvases.push(c);
    return c as unknown as HTMLCanvasElement;
  }) as typeof document.createElement);
}

afterEach(() => {
  canvases.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('canvas size', () => {
  const shapes: [string, number, number][] = [
    ['a 12 MP phone photo', 4032, 3024],
    ['a 48 MP phone photo, portrait', 6000, 8000],
    ['a square scan', 5000, 5000],
    ['the largest square the long side allows', 3600, 3600],
    ['a very wide strip', 20000, 300],
    ['a very tall strip', 300, 20000],
  ];
  it.each(shapes)('%s stays under the iOS canvas limit and the long side', async (_name, w, h) => {
    stubCanvas();
    vi.stubGlobal('createImageBitmap', async () => ({ width: w, height: h, close: () => undefined }));
    const page = await decodePageImage(new Blob(['x'], { type: 'image/jpeg' }), 0, 'image', 3600);
    expect(canvases).toHaveLength(1);
    const c = canvases[0]!;
    expect(c.width * c.height).toBeLessThanOrEqual(IOS_CANVAS_PIXELS);
    expect(Math.max(c.width, c.height)).toBeLessThanOrEqual(3600);
    expect(page.width).toBe(c.width);
    expect(page.height).toBe(c.height);
  });

  it('the worst case of the default is 3600 x 3600, 12.96 million pixels, with room to spare', () => {
    expect(3600 * 3600).toBeLessThan(IOS_CANVAS_PIXELS * 0.8);
    // The pdf.js fallback renders at a 3000 px long side (src/chordsheet/pdf-render.ts), smaller still.
    expect(3000 * 3000).toBeLessThan(3600 * 3600);
  });
});

describe('an engine that refuses createImageBitmap or its from-image option', () => {
  it('decodes with the picture element instead, orientation applied by the element', async () => {
    stubCanvas();
    const calls: unknown[] = [];
    vi.stubGlobal('createImageBitmap', async (_b: Blob, opts?: unknown) => {
      calls.push(opts);
      throw new TypeError('Invalid value for imageOrientation');
    });
    class FakeImage {
      naturalWidth = 1200;
      naturalHeight = 1600;
      src = '';
      decode = async (): Promise<void> => undefined;
    }
    vi.stubGlobal('Image', FakeImage);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const page = await decodePageImage(new Blob(['x'], { type: 'image/jpeg' }), 0, 'image', 3600);
    expect(calls).toEqual([{ imageOrientation: 'from-image' }]);
    expect([page.width, page.height]).toEqual([1200, 1600]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('says the picture could not be read when the element cannot decode it either', async () => {
    stubCanvas();
    vi.stubGlobal('createImageBitmap', async () => {
      throw new Error('nope');
    });
    class BrokenImage {
      naturalWidth = 0;
      naturalHeight = 0;
      src = '';
      decode = async (): Promise<void> => {
        throw new Error('broken');
      };
    }
    vi.stubGlobal('Image', BrokenImage);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const err = await decodePageImage(new Blob(['x']), 0, 'image', 3600).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LoadPageError);
    expect((err as LoadPageError).code).toBe('decode-failed');
  });
});
