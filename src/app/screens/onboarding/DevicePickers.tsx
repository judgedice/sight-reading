import { useState } from 'react';
import type { OutputMode } from '../../../core/types.ts';
import { Select } from '../../../ui/components/form/index.ts';
import { copy, type CopyKey } from '../../../ui/copy/copy.ts';
import { MicPicker, useInputPicker } from '../../input-picker.tsx';
import type { CalibrationServices } from '../calibration/services.ts';

const LOCKED_ID = 'ob-devices-locked';

/**
 * The output choices the player is offered. This is the one place the setup names them: today they are the
 * `practice.outputMode` setting (speakers, wired headphones, Bluetooth). When the engine lists real output devices,
 * swap this list and `OutputChoice`'s `value` and `onChange` for the device list; nothing else in the wizard reads it.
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
}

/** Where sound comes out: the existing output setting as a select. */
export function OutputChoice({ value, onChange, disabled = false }: OutputChoiceProps) {
  return (
    <Select
      ariaLabel={copy('onboarding.timing.output')}
      options={OUTPUT_OPTIONS.map((o) => ({ value: o.value, label: copy(o.key) }))}
      value={value}
      disabled={disabled}
      onChange={(v) => onChange(v as OutputMode)}
    />
  );
}

/**
 * The devices, chosen on the Microphone step before anything is measured (one calibration pass later measures this
 * setup, once): where sound comes out, and where it comes in (the same microphone picker as Calibration and Settings).
 */
export function DevicePickers({ calibration }: { calibration: Pick<CalibrationServices, 'prefs' | 'setPrefs' | 'inputs'> }) {
  const [output, setOutput] = useState<OutputMode>(() => calibration.prefs().outputMode);
  const mic = useInputPicker(calibration.inputs);
  const change = (mode: OutputMode): void => {
    setOutput(mode);
    void calibration.setPrefs({ outputMode: mode });
  };
  return (
    <div className="ob-devices" data-testid="ob-devices">
      <dl className="ob-devices-list">
      <div className="ob-devices-row">
        <dt className="ob-devices-label">{copy('onboarding.timing.output')}</dt>
        <dd className="ob-devices-value" data-testid="ob-output">
          <OutputChoice value={output} onChange={change} />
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
