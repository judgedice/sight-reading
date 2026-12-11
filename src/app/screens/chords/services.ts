/** What the Guitar chords screens need from the composition root. The screens never reach IndexedDB or the page reader directly. */
import { createContext, useContext } from 'react';
import type { KeyValue } from '../../../core/platform.ts';
import type { Interval, ScaleRef } from '../../../core/types.ts';
import type { ChartStore } from '../../../store/charts.ts';
import type { ChordsSound } from './chord-player.ts';
import type { ReaderPort } from './reader.ts';
import type { ShippedPattern } from './videos.ts';

/** What the video clips need from the composition root. Nothing of the video site loads until the player presses a video button. */
export interface ChordVideoServices {
  /** The device's key-value store: the player's decisions about clips (`chordvideos:`) and the notice they have read. */
  kv: KeyValue;
  /** False when the device reports no connection: the clip is not even tried. Default: `navigator.onLine`. */
  online?(): boolean;
  /** The page's origin, or null when it is not an http(s) one (the shell's `tauri://localhost`, where the site's player may refuse the page). Default: `location`. */
  pageOrigin?(): string | null;
  /**
   * The shell only: the address (`http://127.0.0.1:<port>`) of the engine's player page. A page on `tauri://localhost` sends the video
   * site no Referer and the player then refuses it (Error 153), so the shell frames this page, which holds only the site's player.
   * Called after the notice and never before. Absent on the web, where the player's own address is framed.
   */
  loopbackPlayer?(): Promise<string>;
  /** How long to wait for the player to speak before the strum plays instead, ms. Default 15000. */
  loadTimeoutMs?: number;
  /** The candidates. Default: the shipped `config/chord-videos.json`. */
  patterns?: readonly ShippedPattern[];
}

/** The player's instrument as the chart needs it. */
export interface ChartInstrument {
  id: string;
  label: string;
  /** Written pitch minus sounding pitch: 0 and 0 for a concert instrument. */
  written: Interval;
  guitar: boolean;
  /** The written MIDI range "Play the changes" puts its notes in. Absent: the instrument has no drill (concert pitch, or no scales configured). */
  drillRange?: readonly [number, number];
}

/** What the block chords of a progression are doing. */
export interface ProgressionState {
  playing: boolean;
  /** The chord sounding, from 0, or null. */
  index: number | null;
  /** The last press could not start a sound. */
  failed: boolean;
}

/** Plays a progression as block chords on the piano sound (Reharmonize). Output only: it never asks for the microphone. */
export interface ProgressionSound {
  /** Call from the click. Each chord's concert MIDI notes sound together for its beats; a second call replaces the first. */
  play(chords: readonly { midis: readonly number[]; beats: number }[], bpm: number): Promise<void>;
  stop(): void;
  /** Starts loading the piano samples. Never plays. */
  prepare(): void;
  state: { get(): ProgressionState; subscribe(listener: () => void): () => void };
}

/** "Chord backing" in Play the changes, as the panel shows it. */
export interface BackingChoice {
  /** The chords sound behind the next drill. */
  on: boolean;
  /** The output is speakers: the microphone hears the chords too, and the panel says so. */
  speakers: boolean;
}

/**
 * The remembered "Chord backing" switch. Until the player sets it, it follows the output: on with headphones, off on
 * speakers (the microphone would hear the chords, and they are the very notes the drill asks for). Once set, the
 * player's choice holds for both.
 */
export interface ChangesBacking {
  get(): BackingChoice;
  subscribe(listener: () => void): () => void;
  set(on: boolean): void;
}

/** Concert pitch, not guitar: what the chart assumes when the shell gives no instrument. */
export const CONCERT_INSTRUMENT: ChartInstrument = { id: 'concert', label: 'concert pitch', written: { diatonic: 0, chromatic: 0 }, guitar: false };

export interface ChordsServices {
  /** The instrument in the player's settings. Absent: concert pitch. `get` returns the same object until the instrument changes. */
  instrument?: { get(): ChartInstrument; subscribe(listener: () => void): () => void };
  charts: ChartStore;
  /** Loads the page reader (its own chunk). Called when the player first adds a page. */
  loadReader(): Promise<ReaderPort>;
  /** The audio backend for playing a shape, and the player's microphone setting. Output only: playing never asks for the microphone. */
  sound: ChordsSound;
  /** Starts a "Play the changes" drill as a try (a scale reference with `changes`) at a tempo; the caller then goes to the try screen. Absent: no drill. */
  startChanges?(ref: ScaleRef, bpm: number): void;
  /** The "Chord backing" switch of Play the changes. Absent: no switch, and a drill has no backing. */
  changesBacking?: ChangesBacking;
  /** Hears a progression as block chords (Reharmonize: "Hear original", "Hear new"). Absent: the hear buttons are not shown. */
  progression?: ProgressionSound;
  /** Clips of a shape from the video site, played in place when the player asks. */
  videos: ChordVideoServices;
  /** A new unique id. */
  newId(): string;
  /** The time now, ISO 8601 UTC. */
  now(): string;
}

export const ChordsServicesContext = createContext<ChordsServices | null>(null);

export function useChordsServices(): ChordsServices {
  const s = useContext(ChordsServicesContext);
  if (!s) throw new Error('Guitar chords needs ChordsServicesContext');
  return s;
}
