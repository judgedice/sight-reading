import './metronome.css';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { copy } from '../../ui/copy/copy.ts';
import { Glyph } from '../../ui/primitives/index.ts';
import type { MetronomeController } from './controller.ts';
import { addTap, BEATS_OPTIONS, tapBpm } from './model.ts';
import type { MetronomeServices } from './services.ts';
import { clampPosition, loadPosition, savePosition, type WindowPosition } from './window-position.ts';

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
    <>
      <span className="ui-visually-hidden" id="mtr-tempo-label">
        {copy('metronome.tempo')}
        {', '}
        {copy('metronome.tempoUnit')}
      </span>
      <div className="mtr-tempo-row">
        <button type="button" className="mtr-step" aria-label={copy('metronome.slower')} disabled={s.bpm <= s.range.min} onClick={() => c.setBpm(s.bpm - 1)}>
          {'−'}
        </button>
        <input
          className="mtr-number"
          type="number"
          inputMode="numeric"
          aria-labelledby="mtr-tempo-label"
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
        <button type="button" className="mtr-step" aria-label={copy('metronome.faster')} disabled={s.bpm >= s.range.max} onClick={() => c.setBpm(s.bpm + 1)}>
          {'+'}
        </button>
      </div>
      <button
        type="button"
        className="mtr-tap"
        data-testid="metronome-tap"
        onClick={(e) => {
          taps.current = addTap(taps.current, e.timeStamp);
          const bpm = tapBpm(taps.current, s.range);
          if (bpm !== null) c.setBpm(bpm);
        }}
      >
        {copy('metronome.tap')}
      </button>
      <input
        className="mtr-slider"
        type="range"
        aria-label={copy('metronome.tempo')}
        data-testid="metronome-slider"
        min={s.range.min}
        max={s.range.max}
        step={1}
        value={s.bpm}
        onChange={(e) => c.setBpm(Number(e.target.value))}
      />
    </>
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
    <div className="mtr" data-testid="metronome-panel" data-running={s.running} onKeyDown={onKeyDown}>
      <button ref={startRef} type="button" className="mtr-start" data-testid="metronome-toggle" onClick={() => c.toggle()}>
        {copy(s.running ? 'metronome.stop' : 'metronome.start')}
      </button>
      <Tempo c={c} />
      <div className="mtr-options">
        <div className="mtr-beats" role="group" aria-label={copy('metronome.beats')}>
          {BEATS_OPTIONS.map((n) => (
            <button key={n} type="button" className="mtr-beat" aria-pressed={s.beatsPerBar === n} aria-label={copy('metronome.beatsOption', { n })} onClick={() => c.setBeatsPerBar(n)}>
              {n}
            </button>
          ))}
        </div>
        <label className="mtr-accent">
          <input type="checkbox" checked={s.accent} data-testid="metronome-accent" onChange={(e) => c.setAccent(e.target.checked)} />
          <span>{copy('metronome.accent')}</span>
        </label>
      </div>
      <div className="mtr-dots" role="img" aria-label={copy('metronome.indicator')} data-testid="metronome-dots">
        {Array.from({ length: s.beatsPerBar }, (_, i) => {
          const on = s.running && s.beat === i;
          return <span key={on ? `${i}-${s.pulse}` : i} className="mtr-dot" data-one={i === 0} data-on={on} data-testid={`metronome-dot-${i + 1}`} />;
        })}
      </div>
      <p className={s.failed ? 'mtr-status' : 'mtr-status ui-visually-hidden'} role="status" aria-live="polite" data-testid="metronome-status">
        {s.failed ? copy('metronome.failed') : s.running ? copy('metronome.running', { bpm: s.bpm }) : copy('metronome.stopped')}
      </p>
    </div>
  );
}

export interface MetronomeButtonProps {
  /** Whether the window is open (it lives in the shell, so it stays open from one screen to the next). */
  open: boolean;
  onToggle: () => void;
  /** The shell keeps hold of the button so Escape can give focus back to it. */
  buttonRef?: RefObject<HTMLButtonElement | null> | undefined;
  /** The window's id, for aria-controls. */
  windowId: string;
}

/**
 * The Metronome's icon button, always visible. The click belongs to the window: it starts there, runs while the window
 * is open (from one screen to the next), and stops when the window closes, by whatever way. Disabled, with the reason
 * as its label, while a count-in or a try runs (the click is stopped then and does not come back by itself).
 */
export function MetronomeButton({ open, onToggle, buttonRef, windowId }: MetronomeButtonProps) {
  const services = useMetronomeServices();
  if (!services) return null;
  return <Inner c={services.controller} open={open} onToggle={onToggle} buttonRef={buttonRef} windowId={windowId} />;
}

function Inner({ c, open, onToggle, buttonRef, windowId }: MetronomeButtonProps & { c: MetronomeController }) {
  const s = useSnapshot(c);
  const label = s.busy ? copy(s.busyReason === 'listening' ? 'tools.unavailableListening' : 'tools.unavailable', { tool: copy('metronome.button') }) : copy('metronome.button');
  return (
    <button
      ref={buttonRef}
      type="button"
      className="app-tool app-metronome"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? windowId : undefined}
      aria-disabled={s.busy || undefined}
      aria-label={label}
      title={label}
      onClick={() => {
        if (!s.busy) onToggle();
      }}
    >
      <Glyph id="metronome" size={22} />
    </button>
  );
}

export interface MetronomeWindowProps {
  open: boolean;
  onClose: () => void;
  id: string;
  /** Focus goes back here when Escape or the close button shuts the window. */
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * The Metronome's floating window: a small tool window above every screen and below any dialog. It is not modal: no
 * scrim, no focus trap, nothing beneath is blocked, and it stays open from one screen to the next until it is closed.
 * Escape closes it when focus is inside. Closing it, by the close button, Escape, the icon or a count-in or a try,
 * stops the click; opening it again shows it stopped, with the last settings. On a wide screen it is
 * dragged by its title bar, with the mouse or a finger, and stays where it was left; on a phone it is a strip docked
 * above the tab bar.
 */
export function MetronomeWindow(props: MetronomeWindowProps) {
  const services = useMetronomeServices();
  if (!services || !props.open) return null;
  return <WindowInner c={services.controller} kv={services.kv} {...props} />;
}

/** The window is a docked strip on a phone, so it is only dragged where it floats. */
const PHONE = '(max-width: 40rem)';
const subscribePhone = (onChange: () => void): (() => void) => {
  const m = window.matchMedia?.(PHONE);
  m?.addEventListener('change', onChange);
  return () => m?.removeEventListener('change', onChange);
};
const isPhone = (): boolean => window.matchMedia?.(PHONE).matches ?? false;

function WindowInner({ c, onClose, id, returnFocus, kv }: MetronomeWindowProps & { c: MetronomeController; kv?: MetronomeServices['kv'] | undefined }) {
  const titleId = useId();
  const { busy } = useSnapshot(c);
  const ref = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const drag = useRef<{ pointer: number; dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<WindowPosition | null>(null);
  const [dragging, setDragging] = useState(false);

  // A phone has no room to float over: the window is a strip in the page's own flow, above the bar, so it pushes the
  // bar and the screen down and nothing is ever covered. The screen's sticky bar and floating icons step down by the
  // strip's height (`--mtr-dock-h`, set on the root while the strip is there).
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!phone) return undefined;
    const el = document.createElement('div');
    el.className = 'mtr-dock';
    document.body.prepend(el);
    setDock(el);
    const root = document.documentElement;
    root.setAttribute('data-mtr-docked', 'true');
    const measure = (): void => root.style.setProperty('--mtr-dock-h', `${el.getBoundingClientRect().height}px`);
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.removeAttribute('data-mtr-docked');
      root.style.removeProperty('--mtr-dock-h');
      el.remove();
      setDock(null);
    };
  }, [phone]);

  // The click belongs to the window: however it closes (close button, Escape, the icon, a screen without the tools, a
  // count-in), it stops. The settings are already saved, so the window opens again stopped with the last of them.
  useEffect(() => () => c.stop(), [c]);

  // A count-in or a try closes the window. If focus was inside it, it goes to the screen, not to the page behind.
  useEffect(() => {
    if (!busy) return;
    if (hadFocus.current) document.getElementById('main')?.focus({ preventScroll: true });
    onClose();
  }, [busy, onClose]);

  const viewport = (): { width: number; height: number } => ({ width: document.documentElement.clientWidth, height: document.documentElement.clientHeight });
  const keepInside = useCallback((p: WindowPosition): WindowPosition => {
    const r = ref.current?.getBoundingClientRect();
    return r ? clampPosition(p, { width: r.width, height: r.height }, viewport()) : p;
  }, []);

  // Where the player left it last time, kept inside this viewport.
  useEffect(() => {
    if (!kv) return undefined;
    let live = true;
    void loadPosition(kv).then((p) => {
      if (live && p) setPos(keepInside(p));
    });
    return () => {
      live = false;
    };
  }, [kv, keepInside]);

  // A smaller viewport (a rotated phone, a resized window) pulls the window back in.
  const placed = pos !== null;
  useLayoutEffect(() => {
    if (!placed) return undefined;
    const fix = (): void => setPos((p) => (p ? keepInside(p) : p));
    window.addEventListener('resize', fix);
    return () => window.removeEventListener('resize', fix);
  }, [placed, keepInside]);

  if (busy || (phone && !dock)) return null;
  const close = (): void => {
    onClose();
    returnFocus?.current?.focus();
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button') || window.matchMedia?.(PHONE).matches) return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    drag.current = { pointer: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    setPos(keepInside({ x: e.clientX - d.dx, y: e.clientY - d.dy }));
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (pos && kv) void savePosition(kv, pos);
  };

  return createPortal(
    <div
      ref={ref}
      id={id}
      className="mtr-window"
      role="dialog"
      aria-labelledby={titleId}
      data-testid="metronome-window"
      data-placed={pos ? 'true' : undefined}
      data-dragging={dragging ? 'true' : undefined}
      style={pos ? { ['--mtr-x' as string]: `${pos.x}px`, ['--mtr-y' as string]: `${pos.y}px` } : undefined}
      onFocus={() => {
        hadFocus.current = true;
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) hadFocus.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div className="mtr-window-head" data-testid="metronome-handle" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <h2 id={titleId} className="mtr-window-title">
          {copy('metronome.title')}
        </h2>
        <button type="button" className="ui-icon-button" aria-label={copy('common.close')} title={copy('common.close')} onClick={close}>
          <Glyph id="x" />
        </button>
      </div>
      <MetronomePanel controller={c} />
    </div>,
    phone && dock ? dock : document.body,
  );
}
