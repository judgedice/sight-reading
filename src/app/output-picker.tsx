/**
 * The output device picker Settings shows (native only: a browser plays through the system's default output and cannot
 * name it). The screen sees a small service (`OutputPicker`), built in `compose/output-picker.ts` over the audio backend
 * and the `kv` store; this file holds its shape and the hook that reads it.
 *
 * The "Output" setting beside it (speakers, wired headphones, Bluetooth headphones) says what kind of output the player
 * listens on; it never chose a device. This picker does, and it names the device sound really goes to, so a pair of
 * earbuds that took over the system's output is seen, and warned about when the kind does not match.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OutputMode } from '../core/types.ts';

export interface OutputOption {
  id: string;
  label: string;
}

export interface OutputListing {
  /** Every output the system lists. */
  options: readonly OutputOption[];
  /** The chosen device when it is listed; null while the system's default is followed. */
  selectedId: string | null;
  /** The system's default output now, by name, or null when the system names none. */
  defaultLabel: string | null;
  /** The device sound plays through: the chosen one, or the system's default. Null when it cannot be told. */
  inUse: { label: string; bluetooth: boolean } | null;
  /** The device chosen earlier is not there and the default is used; the choice is kept in case it returns. */
  gone: boolean;
}

export interface OutputPicker {
  list(): Promise<OutputListing>;
  /** Plays through `id` from now on (null: follow the system's default) and remembers it. */
  choose(id: string | null): Promise<OutputListing>;
  /** False while a take or a calibration run is capturing. */
  canChange(): boolean;
}

/** Sound goes to a Bluetooth device while the output is declared as something else: the click arrives late and timing is off. */
export function bluetoothMismatch(mode: OutputMode, inUse: OutputListing['inUse']): boolean {
  return inUse !== null && inUse.bluetooth && mode !== 'bluetooth';
}

export interface OutputPickerView {
  listing: OutputListing | null;
  failed: boolean;
  busy: boolean;
  choose(id: string | null): void;
}

/** How often the list is read again while the screen shows it (the system sends no event when earbuds connect), ms. */
export const OUTPUT_POLL_MS = 3000;

/** Reads the picker: lists on mount and every few seconds, and exposes `choose`. */
export function useOutputPicker(picker: OutputPicker | undefined, pollMs: number = OUTPUT_POLL_MS): OutputPickerView {
  const [listing, setListing] = useState<OutputListing | null>(null);
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const alive = useRef(true);
  const refresh = useCallback((): void => {
    if (!picker) return;
    picker.list().then(
      (l) => alive.current && setListing(l),
      () => undefined,
    );
  }, [picker]);
  useEffect(() => {
    alive.current = true;
    refresh();
    const timer = picker ? setInterval(refresh, pollMs) : null;
    return () => {
      alive.current = false;
      if (timer !== null) clearInterval(timer);
    };
  }, [picker, refresh, pollMs]);
  const choose = useCallback(
    (id: string | null): void => {
      if (!picker) return;
      setChoosing(true);
      setFailed(false);
      picker.choose(id).then(
        (l) => {
          if (!alive.current) return;
          setListing(l);
          setChoosing(false);
        },
        () => {
          if (!alive.current) return;
          setFailed(true);
          setChoosing(false);
          refresh();
        },
      );
    },
    [picker, refresh],
  );
  return { listing, failed, busy: choosing || (picker ? !picker.canChange() : false), choose };
}
