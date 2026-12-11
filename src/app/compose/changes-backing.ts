/**
 * The "Chord backing" switch of Play the changes (`ChangesBacking`, src/app/screens/chords/services.ts): the player's
 * choice kept in the `kv` store under `KV_CHART_BACKING`, and the default while there is none.
 *
 * The output decides. With headphones the chords cannot reach the microphone: on, until the player turns it off. On speakers the
 * microphone hears them, and they cannot be told from the player: the drill's notes are the chord's own tones, so the
 * rule that drops the app's own sounds (`FollowConfig.ownPlayback`, a note starting inside a tone at its pitch class)
 * would drop the player's right notes, and without it a chord tone can be taken for a played note. So on speakers it is
 * off and cannot be turned on (owner, 2026-12-11); the player's choice is kept for the next time there are headphones.
 */
import type { KeyValue } from '../../core/platform.ts';
import type { OutputMode } from '../../core/types.ts';
import type { BackingChoice, ChangesBacking } from '../screens/chords/services.ts';
import { KV_CHART_BACKING } from '../../store/keys.ts';

export interface ChangesBackingDeps {
  kv: KeyValue;
  outputMode: { get(): OutputMode; subscribe(listener: () => void): () => void };
}

export function createChangesBacking(d: ChangesBackingDeps): ChangesBacking {
  /** The player's own choice, or null while the output decides. */
  let chosen: boolean | null = null;
  let current: BackingChoice | null = null;
  const listeners = new Set<() => void>();
  const compute = (): BackingChoice => {
    const speakers = d.outputMode.get() === 'speakers';
    return { on: speakers ? false : (chosen ?? true), speakers };
  };
  const refresh = (): void => {
    const next = compute();
    if (current && current.on === next.on && current.speakers === next.speakers) return;
    current = next;
    listeners.forEach((l) => l());
  };
  d.outputMode.subscribe(refresh);
  void d.kv
    .get(KV_CHART_BACKING)
    .then((v) => {
      const on = v !== null && v !== undefined && typeof v === 'object' && !Array.isArray(v) ? v['on'] : null;
      // A choice made before the store answered wins.
      if (typeof on === 'boolean' && chosen === null) {
        chosen = on;
        refresh();
      }
    })
    .catch(() => undefined);
  return {
    get: () => (current ??= compute()),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(on) {
      chosen = on;
      refresh();
      void d.kv.set(KV_CHART_BACKING, { on }).catch(() => undefined);
    },
  };
}
