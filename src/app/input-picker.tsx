/**
 * The microphone picker both Calibration and Settings show. The screens see a small service (`InputPicker`), built in
 * `compose/input-picker.ts` over the audio backend and the `kv` store; this file holds its shape, the hook that reads
 * it and the one control.
 *
 * What is shown: a labelled select when two or more microphones are listed; one name as plain text when there is only
 * one; and the fallback text, with no select, while the platform cannot say what is there (a browser before the
 * microphone is allowed lists blank names). Names are the system's own words, so they carry `data-user-text`.
 */
import './input-picker.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Select } from '../ui/components/form/index.ts';
import { Glyph } from '../ui/primitives/index.ts';
import { copy } from '../ui/copy/copy.ts';

/** One microphone as shown: `id` is what is stored and opened, `label` is for people (equal names are told apart). */
export interface InputOption {
  id: string;
  label: string;
}

export interface InputListing {
  /** The platform gave names, so a name or a select can be shown. False: show the fallback text only. */
  named: boolean;
  /** Every real microphone, named; empty while `named` is false. */
  options: readonly InputOption[];
  /** The chosen one when it is listed; null while the system default is in use. */
  selectedId: string | null;
  /** The name to show when there is exactly one microphone and so nothing to choose. */
  only: string | null;
  /** The microphone chosen earlier is not there and the default is used; the choice is kept in case it returns. */
  gone: boolean;
}

export interface InputPicker {
  list(): Promise<InputListing>;
  /** Switches to `id` (null: the system default) and remembers it; rejects when it does not open (the old one stays). */
  choose(id: string | null): Promise<InputListing>;
  /** False while a take or a calibration run is capturing: the microphone cannot change then. */
  canChange(): boolean;
  /** Called when the list may have changed (a device plugged in or out). Returns the undo. */
  subscribe(cb: () => void): () => void;
}

export interface InputPickerView {
  listing: InputListing | null;
  /** `failed`: the last change did not open and the old microphone is still in use. `lost`: it stopped the microphone, which opens again at the next start. */
  failed: false | 'failed' | 'lost';
  /** A change is under way, or something is capturing: nothing can change (or start) right now. */
  busy: boolean;
  choose(id: string | null): void;
}

/** Reads the picker: lists on mount and whenever the platform says the list changed, and exposes `choose`. */
export function useInputPicker(picker: InputPicker | undefined): InputPickerView {
  const [listing, setListing] = useState<InputListing | null>(null);
  const [failed, setFailed] = useState<false | 'failed' | 'lost'>(false);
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
    const off = picker?.subscribe(refresh);
    return () => {
      alive.current = false;
      off?.();
    };
  }, [picker, refresh]);
  const choose = useCallback(
    (id: string | null): void => {
      if (!picker) return;
      setFailed(false);
      setChoosing(true);
      picker.choose(id).then(
        (l) => {
          if (!alive.current) return;
          setChoosing(false);
          setListing(l);
        },
        (e: unknown) => {
          if (!alive.current) return;
          setChoosing(false);
          setFailed((e as { name?: string } | null)?.name === 'InputLostError' ? 'lost' : 'failed');
          refresh();
        },
      );
    },
    [picker, refresh],
  );
  return { listing, failed, busy: choosing || (picker ? !picker.canChange() : false), choose };
}

export interface MicPickerProps {
  view: InputPickerView;
  /** The accessible name of the select (the row's label). */
  ariaLabel: string;
  /** The select is disabled: false when only the picker's own busy state counts. */
  disabled?: boolean;
  /** Id of the visible text that says why the select is disabled (a disabled control names its reason). */
  describedBy?: string;
  /** Shows a microphone glyph before the name (the calibration row). */
  glyph?: boolean;
}

/** The select, the single name or the fallback text, and the plain line under it when the earlier choice is gone or a change failed. */
export function MicPicker({ view, ariaLabel, disabled = false, describedBy, glyph = false }: MicPickerProps) {
  const { listing } = view;
  const choices = listing?.named === true ? listing.options : [];
  const options = [{ value: '', label: copy('calibrate.in.default') }, ...choices.map((o) => ({ value: o.id, label: o.label }))];
  const note = view.failed === 'lost' ? copy('audio.input.lost') : view.failed ? copy('audio.input.failed') : listing?.gone ? copy('audio.input.gone') : null;
  return (
    <div className="mic-picker" data-testid="mic-picker">
      {choices.length >= 2 ? (
        <Select
          className="mic-picker-select"
          ariaLabel={ariaLabel}
          options={options}
          value={listing?.selectedId ?? ''}
          disabled={disabled}
          {...(describedBy ? { describedBy } : {})}
          onChange={(v) => view.choose(v === '' ? null : v)}
        />
      ) : (
        <span className="mic-picker-name">
          {glyph ? <Glyph id="mic" size={18} /> : null}
          {listing?.only ? <span data-user-text="">{listing.only}</span> : <span>{copy('calibrate.in.default')}</span>}
        </span>
      )}
      {note ? (
        <p className="mic-picker-note" role="status" data-testid="mic-picker-note">
          {note}
        </p>
      ) : null}
    </div>
  );
}
