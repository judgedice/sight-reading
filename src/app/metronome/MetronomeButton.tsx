import './metronome.css';
import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { copy } from '../../ui/copy/copy.ts';
import { Popover } from '../../ui/primitives/index.ts';
import type { MetronomeController } from './controller.ts';
import { addTap, BEATS_OPTIONS, tapBpm } from './model.ts';
import type { MetronomeServices } from './services.ts';

const Ctx = createContext<MetronomeServices | null>(null);
export const MetronomeServicesProvider = Ctx.Provider;
const useMetronomeServices = (): MetronomeServices | null => useContext(Ctx);

const useSnapshot = (c: MetronomeController) => useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);

function Tempo({ c }: { c: MetronomeController }) {
  const s = useSnapshot(c);
  const [draft, setDraft] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  const commit = (): void => {
    if (draft !== null && draft.trim() !== '') c.setBpm(Number(draft));
    setDraft(null);
  };
  return (
    <div className="mt-tempo">
      <span className="mt-label" id="mt-tempo-label">
        {copy('metronome.tempo')}
      </span>
      <div className="mt-tempo-row">
        <button type="button" className="mt-step" aria-label={copy('metronome.slower')} disabled={s.bpm <= s.range.min} onClick={() => c.setBpm(s.bpm - 1)}>
          {'−'}
        </button>
        <input
          className="mt-number"
          type="number"
          inputMode="numeric"
          aria-labelledby="mt-tempo-label"
          data-testid="metronome-bpm"
          min={s.range.min}
          max={s.range.max}
          value={draft ?? String(s.bpm)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
          }}
        />
        <button type="button" className="mt-step" aria-label={copy('metronome.faster')} disabled={s.bpm >= s.range.max} onClick={() => c.setBpm(s.bpm + 1)}>
          {'+'}
        </button>
        <span className="mt-unit">{copy('metronome.tempoUnit')}</span>
      </div>
      <input
        className="mt-slider"
        type="range"
        aria-label={copy('metronome.tempo')}
        data-testid="metronome-slider"
        min={s.range.min}
        max={s.range.max}
        step={1}
        value={s.bpm}
        onChange={(e) => c.setBpm(Number(e.target.value))}
      />
      <button
        type="button"
        className="mt-tap"
        data-testid="metronome-tap"
        onClick={(e) => {
          taps.current = addTap(taps.current, e.timeStamp);
          const bpm = tapBpm(taps.current, s.range);
          if (bpm !== null) c.setBpm(bpm);
        }}
      >
        {copy('metronome.tap')}
      </button>
    </div>
  );
}

export function MetronomePanel({ controller: c }: { controller: MetronomeController }) {
  const s = useSnapshot(c);
  const startRef = useRef<HTMLButtonElement>(null);
  // Focus moves in on open, so Space reaches the panel at once.
  useEffect(() => startRef.current?.focus(), []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== ' ' || e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    // Buttons and the checkbox keep their own Space.
    if (t.tagName === 'BUTTON' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'checkbox')) return;
    e.preventDefault();
    c.toggle();
  };
  return (
    <div className="mt" data-testid="metronome-panel" data-running={s.running} onKeyDown={onKeyDown}>
      <button ref={startRef} type="button" className="mt-start" data-testid="metronome-toggle" onClick={() => c.toggle()}>
        {copy(s.running ? 'metronome.stop' : 'metronome.start')}
      </button>
      <div className="mt-dots" role="img" aria-label={copy('metronome.indicator')} data-testid="metronome-dots">
        {Array.from({ length: s.beatsPerBar }, (_, i) => {
          const on = s.running && s.beat === i;
          return <span key={on ? `${i}-${s.pulse}` : i} className="mt-dot" data-one={i === 0} data-on={on} data-testid={`metronome-dot-${i + 1}`} />;
        })}
      </div>
      <p className="mt-status" role="status" aria-live="polite" data-testid="metronome-status">
        {s.failed ? copy('metronome.failed') : s.running ? copy('metronome.running', { bpm: s.bpm }) : copy('metronome.stopped')}
      </p>
      <Tempo c={c} />
      <div className="mt-beats" role="group" aria-label={copy('metronome.beats')}>
        <span className="mt-label">{copy('metronome.beats')}</span>
        <div className="mt-beats-row">
          {BEATS_OPTIONS.map((n) => (
            <button key={n} type="button" className="mt-beat" aria-pressed={s.beatsPerBar === n} aria-label={copy('metronome.beatsOption', { n })} onClick={() => c.setBeatsPerBar(n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <label className="mt-accent">
        <input type="checkbox" checked={s.accent} data-testid="metronome-accent" onChange={(e) => c.setAccent(e.target.checked)} />
        <span>{copy('metronome.accent')}</span>
      </label>
    </div>
  );
}

/**
 * The bar's Metronome button and its popover. Absent while a count-in or a try runs. The click belongs to the app, not
 * to the panel: closing the panel or moving between screens with the bar leaves it running, and the button says so.
 */
export function MetronomeButton() {
  const services = useMetronomeServices();
  if (!services) return null;
  return <Inner c={services.controller} />;
}

function Inner({ c }: { c: MetronomeController }) {
  const s = useSnapshot(c);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const panelId = useId();
  // Leaving the bar (a screen without it) lets go of the click; a count-in or try already stopped it.
  useEffect(() => () => c.stop(), [c]);
  useEffect(() => {
    if (s.busy) setOpen(false);
  }, [s.busy]);
  if (s.busy) return null;
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="app-metronome"
        data-running={s.running}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={s.running ? copy('metronome.buttonRunning', { bpm: s.bpm }) : copy('metronome.button')}
        onClick={() => setOpen((o) => !o)}
      >
        {s.running ? <span className="app-metronome-dot" aria-hidden="true" /> : null}
        {copy('metronome.button')}
      </button>
      <Popover open={open} anchor={anchor} onClose={() => setOpen(false)} label={copy('metronome.title')} title={copy('metronome.title')} id={panelId}>
        <MetronomePanel controller={c} />
      </Popover>
    </>
  );
}
