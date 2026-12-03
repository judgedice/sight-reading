/** A scripted `InputPicker` for screen tests and stories: a list of microphones, a choice, and switches for the cases. */
import type { InputListing, InputOption, InputPicker } from './input-picker.tsx';

export interface FakePickerOptions {
  /** The microphones listed (default none). */
  devices?: readonly InputOption[];
  /** False: the platform gives no names yet (a browser before the microphone is allowed). Default true. */
  named?: boolean;
  /** The chosen one at the start (default: the system default). */
  selected?: string | null;
  /** The earlier choice is not there. */
  gone?: boolean;
  /** A take or a calibration run is capturing. */
  busy?: boolean;
}

export interface FakePicker extends InputPicker {
  /** Every `choose` call, in order. */
  readonly chosen: (string | null)[];
  busy: boolean;
  gone: boolean;
  /** The next `choose` rejects (the microphone does not open). */
  failNext: boolean;
  /** The `name` of the error a failing `choose` throws (default none: a plain error). */
  failName: string | null;
  /** Plug or unplug: the list changes and subscribers hear of it. */
  setDevices(list: readonly InputOption[]): void;
}

export function fakePicker(o: FakePickerOptions = {}): FakePicker {
  let devices = [...(o.devices ?? [])];
  let selected = o.selected ?? null;
  const subs = new Set<() => void>();
  const view = (): InputListing => {
    const named = o.named ?? true;
    const options = named ? devices : [];
    return {
      named,
      options,
      selectedId: options.some((d) => d.id === selected) ? selected : null,
      only: options.length === 1 ? (options[0]?.label ?? null) : null,
      gone: p.gone,
    };
  };
  const p: FakePicker = {
    chosen: [],
    busy: o.busy ?? false,
    gone: o.gone ?? false,
    failNext: false,
    failName: null,
    list: async () => view(),
    async choose(id) {
      p.chosen.push(id);
      if (p.busy) throw new Error('busy');
      if (p.failNext) {
        p.failNext = false;
        throw Object.assign(new Error('did not open'), p.failName ? { name: p.failName } : {});
      }
      selected = id;
      p.gone = false;
      return view();
    },
    canChange: () => !p.busy,
    subscribe(cb) {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    setDevices(list) {
      devices = [...list];
      subs.forEach((cb) => cb());
    },
  };
  return p;
}
