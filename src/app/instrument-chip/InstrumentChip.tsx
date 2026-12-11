import './instrument-chip.css';
import { createContext, useContext, useMemo, useState, useSyncExternalStore } from 'react';
import { scaleSetLevel, scaleSetsFor } from '../../session/index.ts';
import { copy } from '../../ui/copy/copy.ts';
import { instrumentName } from '../../ui/copy/instrument-names.ts';
import { instrumentIcon, type PickerResult, type PickerSoundView } from '../../ui/components/picker/index.ts';
import { Glyph } from '../../ui/primitives/index.ts';
import type { HomeServices } from '../screens/home/services.ts';
import { SetupInstrumentPicker } from '../screens/setup/SetupSheet.tsx';
import { applySetupChange, normalize, type SetupContext } from '../screens/setup/model.ts';

/**
 * What the chip needs: the setup's own pieces, so the dialog it opens is the one Learn's "Change instrument" opens and
 * a change here is the one setting every screen reads.
 */
export type InstrumentChipServices = Pick<HomeServices, 'configs' | 'countEligible' | 'settings' | 'profile' | 'scales' | 'pickerSound' | 'playNote' | 'stopSounds'>;

const Ctx = createContext<InstrumentChipServices | null>(null);
export const InstrumentChipServicesProvider = Ctx.Provider;

/** "Alto saxophone (E♭)" reads "Alto saxophone": the key in brackets is for the picker, not the bar. A bracket that tells instruments apart stays. */
export const chipName = (full: string): string => full.replace(/\s*\([A-G][♭♯]?\)$/u, '');

/** The instrument chip of the app bar (owner, 2026-12-11): the active instrument's name, opening the instrument picker. */
export function InstrumentChip() {
  const services = useContext(Ctx);
  if (!services) return null;
  return <Inner services={services} />;
}

function Inner({ services }: { services: InstrumentChipServices }) {
  const settings = useSyncExternalStore(services.settings.subscribe, services.settings.get, services.settings.get);
  const profile = useSyncExternalStore(services.profile.subscribe, services.profile.get, services.profile.get);
  const pickerSound = services.pickerSound;
  const soundState = useSyncExternalStore(
    pickerSound?.state.subscribe ?? NO_SUBSCRIBE,
    pickerSound?.state.get ?? NO_STATE,
    pickerSound?.state.get ?? NO_STATE,
  );
  const [open, setOpen] = useState(false);
  const scalesConfig = services.scales ?? null;
  const ctx = useMemo<SetupContext>(
    () => ({
      cfg: services.configs,
      eligible: services.countEligible,
      showBeta: settings.practicePrefs.showBeta,
      playerLevel: (id) => profile?.instruments[id]?.level ?? (typeof settings.practice.level === 'number' && id === settings.practice.instrumentId ? settings.practice.level : 1),
      scaleLevels: (id) => (scalesConfig ? scaleSetsFor(scalesConfig, id).map((s) => scaleSetLevel(scalesConfig, s)) : []),
    }),
    [services, scalesConfig, settings.practicePrefs.showBeta, settings.practice.level, settings.practice.instrumentId, profile],
  );
  const practice = useMemo(() => normalize(settings.practice, ctx), [settings.practice, ctx]);
  const pickerView = useMemo<PickerSoundView | undefined>(
    () =>
      pickerSound
        ? { play: (id, midis) => pickerSound.play(id, midis), stop: () => pickerSound.stop(), prepare: (id) => pickerSound.prepare(id), playing: soundState.playing, index: soundState.index, failed: soundState.failed }
        : undefined,
    [pickerSound, soundState],
  );
  const inst = services.configs.instrumentById[practice.instrumentId];
  if (!inst) return null;
  const full = instrumentName(inst);
  const name = chipName(full);

  const close = (): void => {
    pickerSound?.stop();
    setOpen(false);
  };
  const done = (r: PickerResult): void => {
    close();
    const cur = services.settings.get();
    if (r.showLessTested !== cur.practicePrefs.showBeta) services.settings.set({ ...cur, practicePrefs: { ...cur.practicePrefs, showBeta: r.showLessTested } });
    if (r.instrumentId === practice.instrumentId) return;
    // Anything sounding stops: the new instrument has its own sound and its own chords.
    services.stopSounds?.();
    const ctxNow: SetupContext = { ...ctx, showBeta: r.showLessTested };
    const { next } = applySetupChange(normalize(services.settings.get().practice, ctxNow), { instrumentId: r.instrumentId }, ctxNow);
    services.settings.set({ ...services.settings.get(), practice: next });
  };
  const hearNote = services.playNote ? (midi: number): void => void services.playNote?.(midi).catch(() => undefined) : undefined;

  return (
    <>
      <button type="button" className="app-chip" aria-label={copy('nav.instrument.chip', { name })} aria-haspopup="dialog" title={full} data-testid="instrument-chip" onClick={() => setOpen(true)}>
        <Glyph id={instrumentIcon(inst.family)} size={20} className="app-chip-icon" />
        <span className="app-chip-name" aria-hidden="true">
          {name}
        </span>
        <Glyph id="chevron-down" size={16} className="app-chip-caret" />
      </button>
      <SetupInstrumentPicker open={open} value={practice} ctx={ctx} onDone={done} onCancel={close} onHearNote={hearNote} sound={pickerView} />
    </>
  );
}

const NO_SUBSCRIBE = (): (() => void) => () => undefined;
const NO_STATE_VALUE = { playing: null, index: null, failed: false };
const NO_STATE = (): typeof NO_STATE_VALUE => NO_STATE_VALUE;
