/**
 * The one place the Guitar chords screens touch `src/chordsheet/` (the page reader). Everything else in this folder talks
 * to the neutral `ReaderPort` below, so a change in that package's API is a change here only. The package is loaded with
 * a dynamic import() when the player first adds a page: nothing of it is in the section's own chunk.
 */
import type { ChartBox } from '../../../store/charts.ts';

export type ReaderErrorCode = 'unsupported' | 'decode' | 'pdf' | 'other';

export class ReaderError extends Error {
  constructor(
    readonly code: ReaderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ReaderError';
  }
}

/** The player stopped the reading. */
export class ReadStopped extends Error {
  constructor() {
    super('Reading was stopped.');
    this.name = 'ReadStopped';
  }
}

export interface PickedPage {
  /** Zero-based page number inside the file. */
  index: number;
  width: number;
  height: number;
  /** The picture to show and to save. */
  image: Blob;
  /** Opaque handle the reader needs back for `read`. */
  handle: unknown;
}

export interface ReadChord {
  id: string;
  systemIndex: number;
  barIndex: number | null;
  box: ChartBox;
  raw: string;
  suggestions: { display: string; score: number }[];
  /** The symbol the reader commits to, as display text, or null. */
  chosen: string | null;
  /** 0 to 1. */
  confidence: number;
}

export interface ReadSystem {
  index: number;
  band: ChartBox;
  barlines: number[];
  firstBar: number | null;
}

export interface ReadResult {
  /** The tempo marking on the page, in beats a minute, when the reader found one. */
  tempo?: number | null;
  chords: ReadChord[];
  systems: ReadSystem[];
}

export type ReadStage = 'prepare' | 'layout' | 'candidates' | 'recognise' | 'done';

export interface ReadOptions {
  onProgress?(stage: ReadStage, fraction: number): void;
  signal?: AbortSignal;
}

export interface ReaderPort {
  /** The pages of an uploaded PDF or picture. Rejects with `ReaderError`. */
  open(file: File): Promise<PickedPage[]>;
  /** Reads the chord symbols on a page. Rejects with `ReadStopped` when cancelled, else `ReaderError`. */
  read(page: PickedPage, options?: ReadOptions): Promise<ReadResult>;
  dispose(): void;
}

/** The real reader, backed by `src/chordsheet/`. */
export async function loadReaderPort(): Promise<ReaderPort> {
  const sheet = await import('../../../chordsheet/index.ts');
  const reader = sheet.createPageReader();
  return {
    async open(file) {
      try {
        const pages = await sheet.loadPage(file);
        return pages.map((p) => ({ index: p.index, width: p.width, height: p.height, image: p.display, handle: p }));
      } catch (e) {
        if (e instanceof sheet.LoadPageError) throw new ReaderError(e.code === 'unsupported' ? 'unsupported' : e.code === 'pdf-failed' ? 'pdf' : 'decode', e.message);
        throw new ReaderError('other', e instanceof Error ? e.message : 'The file could not be opened.');
      }
    },
    async read(page, options = {}) {
      try {
        const r = await reader.read(page.handle as Parameters<typeof reader.read>[0], {
          ...(options.signal ? { signal: options.signal } : {}),
          ...(options.onProgress ? { onProgress: (p: { stage: ReadStage; fraction: number }) => options.onProgress?.(p.stage, p.fraction) } : {}),
        });
        return {
          systems: r.systems.map((s) => ({ index: s.index, band: { ...s.band }, barlines: [...s.barlines], firstBar: Number.isFinite(s.firstBar) ? s.firstBar : null })),
          chords: r.items.map((it) => ({
            id: it.id,
            systemIndex: it.systemIndex,
            barIndex: it.barIndex,
            box: { ...it.box },
            raw: it.raw,
            suggestions: it.suggestions.map((s) => ({ display: s.display, score: s.score })),
            chosen: it.chosen,
            confidence: it.confidence,
          })),
        };
      } catch (e) {
        if (e instanceof sheet.ReadCancelled) throw new ReadStopped();
        throw new ReaderError('other', e instanceof Error ? e.message : 'The page could not be read.');
      }
    },
    dispose: () => reader.dispose(),
  };
}
