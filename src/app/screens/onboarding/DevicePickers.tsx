import { useState } from 'react';
import type { OutputMode } from '../../../core/types.ts';
import { Select } from '../../../ui/components/form/index.ts';
import { copy, type CopyKey } from '../../../ui/copy/copy.ts';
import { MicPicker, useInputPicker } from '../../input-picker.tsx';
import { bluetoothMismatch, useOutputPicker, type OutputPicker } from '../../output-picker.tsx';
import type { CalibrationServices } from '../calibration/services.ts';

const LOCKED_ID = 'ob-devices-locked';

/**
 * The kind of output the player listens on: the `practice.outputMode` setting (speakers, wired headphones, Bluetooth).
 * It still decides the click's latency and the calibration route. On the native app the real output device is picked
 * beside it (`OutputDevice`); in a browser only the kind is offered.
 */
const OUTPUT_OPTIONS: readonly { value: OutputMode; key: CopyKey }[] = [
  { value: 'speakers', key: 'output.speakers' },
  { value: 'wired', key: 'output.wiredHeadphones' },
  { value: 'bluetooth', key: 'output.bluetooth' },
];

export interface OutputChoiceProps {
  value: OutputMode;
  onChange: (mode: OutputMode) => void;
  disabled?: boolean;
  /** The label: the kind choice reads "Sound comes out of" alone (web), and "Kind of output" beside the device list (native). */
  label?: string;
}

/** Where sound comes out: the existing output setting as a select. */
export function OutputChoice({ value, onChange, disabled = false, label = copy('onboarding.timing.output') }: OutputChoiceProps) {
  return (
    <Select
      ariaLabel={label}
      options={OUTPUT_OPTIONS.map((o) => ({ value: o.value, label: copy(o.key) }))}
      value={value}
      disabled={disabled}
      onChange={(v) => onChange(v as OutputMode)}
    />
  );
}

/**
 * Native only: the real output device (the system default, named, and every output the system lists), as Settings
 * offers it, with a warning when the device in use is Bluetooth while the kind says otherwise.
 */
function OutputDevice({ picker, kind }: { picker: OutputPicker; kind: OutputMode }) {
  const out = useOutputPicker(picker);
  const l = out.listing;
  if (!l) return <span className="ob-hint">{copy('onboarding.output.loading')}</span>;
  return (
    <div className="ob-output-device">
      <Select
        ariaLabel={copy('settings.audio.outputDevice')}
        options={[
          { value: '', label: l.defaultLabel ? copy('settings.audio.outputDevice.default', { device: l.defaultLabel }) : copy('settings.audio.outputDevice.defaultUnnamed') },
          ...l.options.map((o) => ({ value: o.id, label: o.label })),
        ]}
        value={l.selectedId ?? ''}
        disabled={out.busy}
        describedBy="ob-output-inuse"
        onChange={(v) => out.choose(v === '' ? null : v)}
      />
      <p id="ob-output-inuse" className="ob-hint" data-testid="ob-output-inuse">
        {l.inUse ? copy('settings.audio.outputDevice.inUse', { device: l.inUse.label }) : ''}
      </p>
      {l.gone ? <p className="ob-hint">{copy('settings.audio.outputDevice.gone')}</p> : null}
      {out.failed ? <p className="ob-hint">{copy('settings.audio.outputDevice.failed')}</p> : null}
      {bluetoothMismatch(kind, l.inUse) ? (
        <p className="ob-hint ob-hint-warn" role="status" data-testid="ob-output-mismatch">
          {copy('onboarding.output.bluetooth', { device: l.inUse?.label ?? '' })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The devices, chosen on the Microphone step before anything is measured (one calibration pass later measures this
 * setup, once): where sound comes out, and where it comes in (the same microphone picker as Calibration and Settings).
 */
export function DevicePickers({ calibration, outputs }: { calibration: Pick<CalibrationServices, 'prefs' | 'setPrefs' | 'inputs'>; outputs?: OutputPicker | undefined }) {
  const [output, setOutput] = useState<OutputMode>(() => calibration.prefs().outputMode);
  const mic = useInputPicker(calibration.inputs);
  const change = (mode: OutputMode): void => {
    setOutput(mode);
    void calibration.setPrefs({ outputMode: mode });
  };
  return (
    <div className="ob-devices" data-testid="ob-devices">
      <dl className="ob-devices-list">
      {outputs ? (
        <div className="ob-devices-row">
          <dt className="ob-devices-label">{copy('settings.audio.outputDevice')}</dt>
          <dd className="ob-devices-value" data-testid="ob-output-device">
            <OutputDevice picker={outputs} kind={output} />
          </dd>
        </div>
      ) : null}
      <div className="ob-devices-row">
        <dt className="ob-devices-label">{copy(outputs ? 'onboarding.output.kind' : 'onboarding.timing.output')}</dt>
        <dd className="ob-devices-value" data-testid="ob-output">
          <OutputChoice value={output} onChange={change} label={copy(outputs ? 'onboarding.output.kind' : 'onboarding.timing.output')} />
        </dd>
      </div>
      <div className="ob-devices-row">
        <dt className="ob-devices-label">{copy('calibrate.in.label')}</dt>
        <dd className="ob-devices-value" data-testid="ob-mic-choice">
          <MicPicker view={mic} ariaLabel={copy('calibrate.in.label')} disabled={mic.busy} {...(mic.busy ? { describedBy: LOCKED_ID } : {})} glyph />
        </dd>
      </div>
      </dl>
      {mic.busy ? (
        <p id={LOCKED_ID} className="ob-hint">
          {copy('audio.input.changing')}
        </p>
      ) : null}
    </div>
  );
}
