import './tuner.css';
import { createContext, useContext, useEffect, useId, useReducer, useRef, useState } from 'react';
import { copy } from '../../ui/copy/copy.ts';
import { Glyph, Popover } from '../../ui/primitives/index.ts';
import type { MicOutcome } from '../screens/onboarding/services.ts';
import { micProblemKey } from '../screens/states/mic.ts';
import { initialTuner, NEEDLE_RANGE_CENTS, tunerReading, tunerStep, type TunerReading, type TunerState } from './tuner-model.ts';
import type { TunerServices } from './services.ts';

const Ctx = createContext<TunerServices | null>(null);
export const TunerServicesProvider = Ctx.Provider;
export const useTunerServices = (): TunerServices | null => useContext(Ctx);

export type TunerPhase = 'starting' | 'denied' | 'problem' | 'listening';

/**
 * Opens the microphone through the shared pitch engine only while `active`, and lets go of it on the way out.
 * `access` is the permission promise made in the click (a gesture), as on Match a note.
 */
export function useTuner(services: TunerServices, active: boolean, access: Promise<MicOutcome> | null): { phase: TunerPhase; problem: Exclude<MicOutcomeProblem, 'denied'> | null; state: TunerState } {
  const [state, dispatch] = useReducer(tunerStep, initialTuner);
  const [phase, setPhase] = useState<TunerPhase>('starting');
  const [problem, setProblem] = useState<Exclude<MicOutcomeProblem, 'denied'> | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    setPhase('starting');
    setProblem(null);
    const inst = services.instrument();
    const engine = services.service;
    void (access ?? services.requestMic())
      .then(async (r) => {
        if (!live) return;
        if (!r.ok) {
          if (r.problem === 'denied') setPhase('denied');
          else {
            setProblem(r.problem);
            setPhase('problem');
          }
          return;
        }
        setPhase('listening');
        await engine.listenAny(inst.id, (f) => {
          if (live) dispatch({ t: f.t, midi: f.midi, cents: f.cents });
        });
      })
      .catch(() => {
        if (live) setPhase('problem');
      });
    return () => {
      live = false;
      engine.stop();
    };
  }, [active, services, access]);
  return { phase, problem, state };
}

type MicOutcomeProblem = Extract<MicOutcome, { ok: false }>['problem'];

function Needle({ r }: { r: TunerReading | null }) {
  return (
    <div className="tn-meter" aria-hidden="true" data-testid="tuner-meter">
      <div className="tn-track">
        <div className="tn-band" />
        <div className="tn-centre" />
        {r ? <div className="tn-needle" data-verdict={r.verdict} data-testid="tuner-needle" style={{ left: `${r.at * 100}%` }} /> : null}
      </div>
      <div className="tn-scale">
        <span>{`-${NEEDLE_RANGE_CENTS}`}</span>
        <span>{'0'}</span>
        <span>{`+${NEEDLE_RANGE_CENTS}`}</span>
      </div>
    </div>
  );
}

/** What a screen reader hears: the note and whether it is in tune, flat or sharp, never the cents, which change many times a second. */
function announceText(r: TunerReading): string {
  const state = r.verdict === 'in-tune' ? copy('tuner.inTune') : r.verdict === 'flat' ? copy('tuner.verdict.flat') : copy('tuner.verdict.sharp');
  return copy('tuner.reading', { note: r.written, state });
}

function stateText(r: TunerReading): string {
  return r.verdict === 'in-tune' ? copy('tuner.inTune') : r.verdict === 'flat' ? copy('tuner.flat', { cents: Math.abs(r.cents) }) : copy('tuner.sharp', { cents: r.cents });
}

export interface TunerPanelProps {
  services: TunerServices;
  access: Promise<MicOutcome> | null;
}

/** The panel body. Mounted only while open, so the microphone is open only then. */
export function TunerPanel({ services, access }: TunerPanelProps) {
  const inst = services.instrument();
  const { phase, problem, state } = useTuner(services, true, access);
  const reading = phase === 'listening' ? tunerReading(inst, state) : null;
  return (
    <div className="tn" data-testid="tuner-panel" data-phase={phase} data-verdict={reading?.verdict}>
      {phase === 'denied' ? (
        <p className="tn-message" role="alert">
          {copy('tuner.denied')}
        </p>
      ) : phase === 'problem' ? (
        <p className="tn-message" role="alert">
          {copy(micProblemKey(problem ?? 'no-device'))}
        </p>
      ) : (
        <>
          <p className="tn-note" data-testid="tuner-note" aria-hidden="true">
            {reading ? reading.written : '–'}
          </p>
          <p className="tn-concert" data-testid="tuner-concert">
            {reading?.transposed ? copy('tuner.concert', { note: reading.concert }) : ' '}
          </p>
          <Needle r={reading} />
          <p className="tn-state" data-testid="tuner-state" aria-hidden="true">
            {phase === 'starting' ? copy('tuner.starting') : reading ? copy('tuner.reading', { note: reading.written, state: stateText(reading) }) : copy('tuner.play')}
          </p>
          <p className="ui-visually-hidden" data-testid="tuner-announce" role="status" aria-live="polite">
            {phase === 'starting' ? copy('tuner.starting') : reading ? announceText(reading) : copy('tuner.play')}
          </p>
          <p className="tn-reference">{copy('tuner.reference', { hz: Math.round(services.a4Hz() * 10) / 10 })}</p>
        </>
      )}
    </div>
  );
}

/** True while a count-in or a try runs (the session owns the microphone then); follows the session's changes. */
export function useBusy(services: TunerServices | null): boolean {
  const [busy, setBusy] = useState(() => services?.busy() ?? false);
  useEffect(() => {
    if (!services) return undefined;
    const read = (): void => setBusy(services.busy());
    read();
    return services.onBusyChange(read);
  }, [services]);
  return busy;
}

/**
 * The Tuner's icon button and its popover, always visible. It is disabled, with the reason as its label, while a
 * count-in or a try runs; the microphone is open only while the panel is.
 */
export function TunerButton() {
  const services = useTunerServices();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const access = useRef<Promise<MicOutcome> | null>(null);
  const panelId = useId();
  const busy = useBusy(services);
  // A count-in or a try started: let go of the microphone at once.
  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);
  if (!services) return null;
  const label = busy ? copy('tools.unavailable', { tool: copy('tuner.button') }) : copy('tuner.button');
  const toggle = (): void => {
    if (busy) return;
    if (open) {
      setOpen(false);
      return;
    }
    // The permission request must run inside the click (01 section 7.1).
    access.current = services.requestMic();
    setOpen(true);
  };
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="app-tool app-tuner"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-disabled={busy || undefined}
        aria-label={label}
        title={label}
        onClick={toggle}
      >
        <Glyph id="tuning-fork" size={22} />
      </button>
      <Popover open={open && !busy} anchor={anchor} onClose={() => setOpen(false)} label={copy('tuner.title')} title={copy('tuner.title')} id={panelId}>
        <TunerPanel services={services} access={access.current} />
      </Popover>
    </>
  );
}
