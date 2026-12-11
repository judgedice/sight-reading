/**
 * Reserved `kv` keys (01 section 11). These are device-local: they are never exported, and import keeps them.
 */

/** The AppSettings document, kept in the `kv` store so the database has the four stores 01 section 11 lists. */
export const KV_SETTINGS = 'settings';
/** Storage-loss marker `{ installId, createdAt, hadProfile }` (05 W12). */
export const KV_INSTALL = 'install';
/** Set once `navigator.storage.persist()` has been requested (05 W12). */
export const KV_PERSIST_REQUESTED = 'persistRequested';

/** Set once the player has read the notice that Guitar chords clips play from the video site (src/app/screens/chords): device-local. */
export const KV_CHORD_VIDEO_NOTICE = 'chordVideoNotice';

/**
 * The microphone the player chose, `{ id }` (src/app/compose/input-picker.ts). Device-local: the id belongs to this
 * browser profile or this computer, so it is never exported and import keeps it. Only the id is kept, never the name.
 */
export const KV_AUDIO_INPUT = 'audioInput';
/** The output device the player chose, `{ id }` (the system's device id), or absent to follow the system's default: device-local, like the microphone. */
export const KV_AUDIO_OUTPUT = 'audioOutput';
/** The view the player last chose on a chart (src/app/screens/chords): device-local, one choice for every chart. */
export const KV_CHART_VIEW = 'chartView';

/** The tempo of a chart's "Play the changes" drill, a number of beats a minute, under `chartTempo:<chart id>` (src/app/screens/chords): travels with a backup, removed with the chart. */
export const KV_CHART_TEMPO_PREFIX = 'chartTempo:';

/** "Chord backing" in Play the changes, `{ on }`, once the player has set the switch (src/app/screens/chords): device-local, as the audio setup is. */
export const KV_CHART_BACKING = 'chartBacking';

/** The standalone metronome's last tempo, beats per bar and accent, `{ bpm, beatsPerBar, accent }` (src/app/metronome): device-local. */
export const KV_METRONOME = 'metronome';
/** Where the player left the Metronome's window, `{ x, y }` in CSS pixels (src/app/metronome): device-local. */
export const KV_METRONOME_WINDOW = 'metronomeWindow';

export const RESERVED_KV_KEYS: readonly string[] = [KV_SETTINGS, KV_INSTALL, KV_PERSIST_REQUESTED, KV_CHORD_VIDEO_NOTICE, KV_AUDIO_INPUT, KV_AUDIO_OUTPUT, KV_CHART_VIEW, KV_CHART_BACKING, KV_METRONOME, KV_METRONOME_WINDOW];
/** Per-try diagnostics traces and their setting (src/session/diagnostics.ts): device-local, never in a backup. */
export const KV_DIAGNOSTICS_PREFIX = 'diag:';

export function isReservedKvKey(key: string): boolean {
  return RESERVED_KV_KEYS.includes(key) || key.startsWith(KV_DIAGNOSTICS_PREFIX);
}
