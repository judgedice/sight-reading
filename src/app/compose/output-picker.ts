/**
 * The output picker's service (`OutputPicker`, src/app/output-picker.tsx): the audio backend's list of outputs, the
 * player's choice kept in the `kv` store under `KV_AUDIO_OUTPUT` as `{ id }`, and the rules between them.
 *
 * - No choice follows the system's default output, as before; the listing names that device.
 * - A remembered output that is not listed any more is not erased: the default plays, the screen says so, and the
 *   choice applies again when the device comes back.
 * - Changing the output closes open audio (an output cannot be swapped under running sound); the next start opens the
 *   chosen device. It is refused while a take or a calibration run is capturing.
 */
import type { AudioBackend, KeyValue } from '../../core/platform.ts';
import type { OutputListing, OutputPicker } from '../output-picker.tsx';
import { KV_AUDIO_OUTPUT } from '../../store/keys.ts';

export interface OutputPickerDeps {
  audio: Pick<AudioBackend, 'listOutputs' | 'chooseOutput' | 'outputChoice' | 'inputBusy'>;
  kv: KeyValue;
  /** After a change was applied; `closed` when open audio was closed for it (the app lets go of what it held open). */
  afterChoose?(closed: boolean): void;
}

export async function readStoredOutput(kv: KeyValue): Promise<string | null> {
  try {
    const v = await kv.get(KV_AUDIO_OUTPUT);
    const id = v !== null && v !== undefined && typeof v === 'object' && !Array.isArray(v) ? v['id'] : null;
    return typeof id === 'string' && id !== '' ? id : null;
  } catch {
    return null;
  }
}

/** Applies the stored choice to a backend that has nothing open yet, so the first unlock opens that output. Never throws. */
export async function restoreOutput(audio: Pick<AudioBackend, 'chooseOutput'>, kv: KeyValue): Promise<void> {
  const id = await readStoredOutput(kv);
  if (id === null || !audio.chooseOutput) return;
  try {
    await audio.chooseOutput(id);
  } catch {
    /* the default plays */
  }
}

/** Null when the platform cannot list its outputs (the web): Settings then shows no device row. */
export function createOutputPicker(d: OutputPickerDeps): OutputPicker | null {
  const { audio, kv } = d;
  if (!audio.listOutputs || !audio.chooseOutput) return null;
  const canChange = (): boolean => !(audio.inputBusy?.() ?? false);
  const list = async (): Promise<OutputListing> => {
    const devices = (await audio.listOutputs?.()) ?? [];
    const saved = await readStoredOutput(kv);
    const chosen = saved !== null ? (devices.find((x) => x.id === saved) ?? null) : null;
    const def = devices.find((x) => x.isDefault) ?? null;
    const fellBack = audio.outputChoice?.().fellBack ?? false;
    const playing = chosen && !fellBack ? chosen : def;
    return {
      options: devices.map((x) => ({ id: x.id, label: x.label })),
      selectedId: chosen ? chosen.id : null,
      defaultLabel: def?.label ?? null,
      inUse: playing ? { label: playing.label, bluetooth: playing.bluetooth } : null,
      gone: saved !== null && (chosen === null || fellBack),
    };
  };
  return {
    list,
    async choose(id) {
      if (!canChange()) throw new Error('the output cannot change while a take or a calibration run is capturing');
      const closed = (await audio.chooseOutput?.(id)) ?? false;
      try {
        if (id === null) await kv.delete(KV_AUDIO_OUTPUT);
        else await kv.set(KV_AUDIO_OUTPUT, { id });
      } catch {
        /* the choice holds for this run; it is not remembered */
      }
      d.afterChoose?.(closed);
      return list();
    },
    canChange,
  };
}
