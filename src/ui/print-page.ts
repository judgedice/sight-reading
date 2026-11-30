/**
 * The print seam: "print this page". On the web, and in every test, it is `window.print()`, called at once so it stays
 * inside the click that asked for it (the page switches itself to its print layout in the `beforeprint` event).
 *
 * `window.print()` does nothing in WKWebView (macOS) and WebKitGTK ignores it under WebDriver, so the native shell
 * installs a printer at start (`setNativePagePrinter`, called by the composition root with `platform/native`'s printer)
 * that asks the engine for the system print dialog. That dialog sends no `beforeprint` the page can count on, so the caller
 * passes `before` (switch to the print layout, resolve when it is painted) and `after` (the print job is handed over).
 * When the engine cannot print (mobile), the page falls back to `window.print()`.
 */
import type { PagePrinter } from '../core/print-page.ts';

export type { PagePrinter };

let nativePrinter: PagePrinter | null = null;

/** Installs (or, with `null`, removes) the native printer. Called once by the composition root inside the shell. */
export function setNativePagePrinter(printer: PagePrinter | null): void {
  nativePrinter = printer;
}

export interface PrintHooks {
  /** Native path only: runs first, resolves once the page shows what should be printed. */
  before?(): void | Promise<void>;
  /** Native path only: runs when the engine has handed the page to the system (or failed to). */
  after?(): void;
}

/** Prints the page: `window.print()` on the web, the system print dialog through the engine in the shell. */
export async function printPage(hooks: PrintHooks = {}): Promise<void> {
  const native = nativePrinter;
  if (!native) {
    window.print();
    return;
  }
  await hooks.before?.();
  try {
    await native();
  } catch {
    window.print();
  }
  hooks.after?.();
}
