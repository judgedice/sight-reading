/**
 * `chordsheet/` public surface: read the chord symbols off a photographed or scanned lead sheet, on the device.
 *   loadPage(file)            PDF or picture to PageImage[] (lazy pdf.js only for PDFs that are not one JPEG per page)
 *   createPageReader()        worker client: read(page, { onProgress, signal }) to PageReading
 *   readPageGray(...)         the same analysis in the calling thread (tests, tools)
 * Load this package with a dynamic import() when the section opens; nothing in it runs at start-up.
 */
export type * from './types.ts';
export { LOW_CONFIDENCE } from './types.ts';
export { loadPage, LoadPageError, sniffKind, type LoadErrorCode, type LoadOptions } from './load-page.ts';
export { createPageReader, ReadCancelled, type PageReader, type PageReaderOptions, type ReadOptions, type WorkerLike } from './client.ts';
export { readPageGray, type ReadDeps, type ReadHooks } from './pipeline.ts';
export { serveReader, type WorkerScopeLike } from './worker-core.ts';
export { guitarGrammar } from './guitar-grammar.ts';
export { basicGrammar } from './basic-grammar.ts';
export { glyphModel } from './glyph-model.ts';
export { extractEmbeddedJpegs } from './pdf-images.ts';
