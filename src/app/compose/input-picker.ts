/**
 * The microphone picker's service (`InputPicker`, src/app/input-picker.tsx): the audio backend's list of inputs, the
 * player's choice kept in the `kv` store, and the rules between them.
 *
 * - The choice is kept as `{ id }` under `KV_AUDIO_INPUT` and nothing else: the id opens the device; the name is read
 *   from the list each time and never stored. The key is device-local (not in backups).
 * - The choice is written only after the backend opened that microphone, so a microphone that does not open leaves the
 *   old one in use and in the store.
 * - A remembered microphone that is not listed any more is not erased. The default is used, the screen says so, and the
 *   choice applies again when the microphone comes back.
 * - The microphone cannot change while a take or a calibration run is capturing (`canChange`); the backend refuses too.
 */
import type { AudioBackend, AudioRouteInfo, KeyValue } from '../../core/platform.ts';
import type { InputListing, InputOption, InputPicker } from '../input-picker.tsx';
import { inputsNamed, labelInputs, readChoice } from '../../platform/shared/audio/input-devices.ts';
import { KV_AUDIO_INPUT } from '../../store/keys.ts';

export interface InputPickerDeps {
  audio: AudioBackend;
  kv: KeyValue;
  /**
   * After a change was applied: the route the backend opened on the new microphone, or null when nothing was open (the
   * route is not known until the next unlock, so what the app shows about timing cannot be judged yet).
   */
  afterChoose?(route: AudioRouteInfo | null): void;
}

/** The stored choice: the id, or null for the default. A value of another shape reads as no choice. */
export async function readStoredInput(kv: KeyValue): Promise<string | null> {
  try {
    const v = await kv.get(KV_AUDIO_INPUT);
    const id = v !== null && typeof v === 'object' && !Array.isArray(v) ? v['id'] : null;
    return typeof id === 'string' && id !== '' ? id : null;
  } catch {
    return null;
  }
}

/**
 * Applies the stored choice to a backend that has nothing open yet, so the first unlock opens that microphone. Call
 * before the first screen can unlock. Never throws: no stored choice, a backend without a picker, or a store that
 * fails all leave the default.
 */
export async function restoreInput(audio: Pick<AudioBackend, 'chooseInput'>, kv: KeyValue): Promise<void> {
  const id = await readStoredInput(kv);
  if (id === null || !audio.chooseInput) return;
  try {
    await audio.chooseInput(id);
  } catch {
    /* the default opens */
  }
}

export function createInputPicker(d: InputPickerDeps): InputPicker {
  const { audio, kv } = d;
  const canChange = (): boolean => !(audio.inputBusy?.() ?? false);
  const list = async (): Promise<InputListing> => {
    const devices = (await audio.listInputs?.()) ?? [];
    const named = inputsNamed(devices);
    const saved = await readStoredInput(kv);
    const choice = readChoice(devices, saved);
    const options: InputOption[] = named ? labelInputs(devices).map((x) => ({ id: x.id, label: x.label })) : [];
    // The browser or the engine opened the default because the chosen one was not there when it opened.
    const fellBack = audio.inputChoice?.().fellBack ?? false;
    return {
      named,
      options,
      selectedId: choice.id !== null && options.some((o) => o.id === choice.id) ? choice.id : null,
      only: options.length === 1 ? (options[0]?.label ?? null) : null,
      gone: choice.gone || (saved !== null && fellBack),
    };
  };
  return {
    list,
    async choose(id) {
      if (!canChange()) throw new Error('the microphone cannot change while a take or a calibration run is capturing');
      if (!audio.chooseInput) throw new Error('this platform cannot change the microphone');
      const route = await audio.chooseInput(id);
      try {
        if (id === null) await kv.delete(KV_AUDIO_INPUT);
        else await kv.set(KV_AUDIO_INPUT, { id });
      } catch {
        /* the choice holds for this run; it is not remembered */
      }
      d.afterChoose?.(route);
      return list();
    },
    canChange,
    subscribe: (cb) => audio.onInputsChange?.(cb) ?? (() => undefined),
  };
}
