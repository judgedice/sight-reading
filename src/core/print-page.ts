/**
 * Types of the print seam ("print what the screen has switched to for paper"). The implementation is
 * `src/ui/print-page.ts` (`window.print()`, or the native printer installed by the composition root); the native shell's
 * printer (`src/platform/native/files.ts`) takes its type from here.
 */

/** A platform's own way to open the print dialog for the page. Rejects when it cannot (mobile: `not-available`). */
export type PagePrinter = () => Promise<void>;
