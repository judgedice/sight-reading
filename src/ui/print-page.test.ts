// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { printPage, setNativePagePrinter } from './print-page.ts';

afterEach(() => {
  setNativePagePrinter(null);
  vi.restoreAllMocks();
});

describe('the print seam', () => {
  it('is window.print() on the web, at once and without the native hooks', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const before = vi.fn();
    const after = vi.fn();
    const done = printPage({ before, after });
    expect(print).toHaveBeenCalledTimes(1); // inside the caller's gesture, before any await
    await done;
    expect(before).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it('in the shell runs before, the engine, then after, and does not call window.print()', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const order: string[] = [];
    setNativePagePrinter(async () => void order.push('engine'));
    await printPage({ before: async () => void order.push('before'), after: () => order.push('after') });
    expect(order).toEqual(['before', 'engine', 'after']);
    expect(print).not.toHaveBeenCalled();
  });

  it('falls back to window.print() when the engine cannot print, and still says it is done', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    setNativePagePrinter(() => Promise.reject(new Error('not-available')));
    const after = vi.fn();
    await printPage({ after });
    expect(print).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
  });
});
