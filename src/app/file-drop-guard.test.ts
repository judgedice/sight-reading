// @vitest-environment jsdom
// File drops in the desktop shell: the window lets the page have them, and a drop outside a drop target does not replace the app.
import { afterEach, describe, expect, it } from 'vitest';
import tauriConf from '../../src-tauri/tauri.conf.json';
import { installFileDropGuard } from './file-drop-guard.ts';

function dragEvent(type: 'dragover' | 'drop', types: string[]): DragEvent {
  const e = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(e, 'dataTransfer', { value: { types, files: [], dropEffect: 'copy' } });
  return e;
}

let remove: (() => void) | null = null;
afterEach(() => {
  remove?.();
  remove = null;
  document.body.innerHTML = '';
});

describe('file drops reach the page', () => {
  it('the shell window does not keep file drops for itself, so the page gets the drop event ("Add a page")', () => {
    // Left out or true, the web view swallows the drop and the page's drop target never hears of it.
    expect((tauriConf.app.windows[0] as { dragDropEnabled?: boolean }).dragDropEnabled).toBe(false);
  });

  it('a file dropped outside a drop target is refused instead of opening in place of the app', () => {
    remove = installFileDropGuard(window);
    for (const type of ['dragover', 'drop'] as const) {
      const e = dragEvent(type, ['Files']);
      document.body.dispatchEvent(e);
      expect(e.defaultPrevented, type).toBe(true);
      expect(e.dataTransfer!.dropEffect).toBe('none');
    }
  });

  it('a drop target that takes the file keeps its own effect, and drags without files are left alone', () => {
    remove = installFileDropGuard(window);
    const zone = document.createElement('div');
    document.body.append(zone);
    zone.addEventListener('drop', (e) => e.preventDefault());
    const taken = dragEvent('drop', ['Files']);
    zone.dispatchEvent(taken);
    expect(taken.dataTransfer!.dropEffect).toBe('copy');
    const text = dragEvent('drop', ['text/plain']);
    document.body.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
  });
});
