/** Public and shared types of the page reader (src/chordsheet). Pure data: no DOM, no classes. */

/** An 8-bit grey image, row-major, 255 = white paper. */
export interface GrayImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

/** One page as the loader hands it over: grey pixels for analysis and a blob to show. */
export interface PageImage {
  /** Zero-based page number inside the uploaded file. */
  readonly index: number;
  readonly width: number;
  readonly height: number;
  readonly gray: GrayImage;
  /** The picture the screen draws boxes over, in the same pixel space as `gray`. */
  readonly display: Blob;
  /** How the pixels were obtained, for diagnostics. */
  readonly source: 'embedded-jpeg' | 'pdfjs' | 'image';
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A staff system in page pixels (the original image, not the deskewed one). */
export interface SystemGeometry {
  /** Reading order, from 0. */
  readonly index: number;
  /** The five staff lines as left and right end points, top line first. */
  readonly lines: readonly { readonly left: Point; readonly right: Point }[];
  /** Mean distance between neighbouring staff lines. */
  readonly spacing: number;
  /** Box around the staff. */
  readonly staff: Box;
  /** The band above the staff where chord symbols sit. */
  readonly band: Box;
  /** Internal bar boundaries: x of each barline (page pixels), left to right, system start and end excluded. */
  readonly barlines: readonly number[];
  /** Bar number (from 1, best effort) of the first bar that starts in this system. */
  readonly firstBar: number;
}

export interface ChordSuggestion {
  readonly display: string;
  readonly score: number;
}

/** One recognised (or half-recognised) chord symbol. */
export interface ChordItem {
  readonly id: string;
  readonly systemIndex: number;
  /** Index of the bar inside the system (0-based), or null when no barlines were found. */
  readonly barIndex: number | null;
  readonly box: Box;
  /** What the glyph reader saw, as text. */
  readonly raw: string;
  readonly suggestions: readonly ChordSuggestion[];
  /** The display string the reader commits to, or null when it will not guess. */
  readonly chosen: string | null;
  /** 0..1. Items under `LOW_CONFIDENCE` are flagged: the screen should ask the player to check them. */
  readonly confidence: number;
}

/** Below this a screen should mark the item as unsure. */
export const LOW_CONFIDENCE = 0.6;

export interface PageReading {
  readonly pageIndex: number;
  readonly width: number;
  readonly height: number;
  /** Estimated skew of the photo in degrees (positive: the page was rotated clockwise). */
  readonly skewDegrees: number;
  readonly systems: readonly SystemGeometry[];
  readonly items: readonly ChordItem[];
  /** Candidates found before recognition; equals items.length. Kept for diagnostics. */
  readonly candidateCount: number;
  /** Milliseconds spent per stage. */
  readonly timings: Readonly<Record<string, number>>;
}

export type ReadStage = 'prepare' | 'layout' | 'candidates' | 'recognise' | 'done';

export interface ReadProgress {
  readonly stage: ReadStage;
  /** 0..1 over the whole page. */
  readonly fraction: number;
}

/**
 * The chord grammar the reader talks to. It is implemented by src/guitar (parser and fuzzy matcher); the page reader
 * only sees this shape, so it can be built and tested without that package.
 */
export interface ChordGrammar {
  /** A parsed chord for text that is a valid chord symbol, else null. The value is opaque to the reader. */
  parse(text: string): unknown | null;
  /** Best guesses for garbled text, best first, score 0..1. */
  suggest(text: string): { display: string; score: number }[];
  /** Canonical display of text `parse` accepts (so "D7alt." and "D7alt" are one item), else null. Optional. */
  canonical?(text: string): string | null;
}
