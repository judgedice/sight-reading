import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { copy } from '../ui/copy/copy.ts';
import { Glyph, GlyphSprite } from '../ui/primitives/index.ts';
import { Link, useRoute } from './router.tsx';
import { TABS } from './routes.tsx';
import { START_BUTTON_ID } from './screens/Placeholder.tsx';
import { MetronomeButton, MetronomeWindow } from './metronome/index.ts';
import { TunerButton } from './tuner/index.ts';
import { ProgressBubble } from './progress-bubble/index.ts';
import { InstrumentChip } from './instrument-chip/index.ts';

export interface ShellProps {
  /** Shows the "iOS: beta" badge next to the brand (05). */
  showBetaBadge?: boolean;
  children: ReactNode;
}

/** Five staff lines with one brass notehead on the third space (06 section 7). */
export function WordmarkMark({ size = 24 }: { size?: number }) {
  return (
    <svg className="app-brand-mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g stroke="var(--text)" strokeWidth="1.3" opacity="0.9">
        <path d="M1.5 4.5h21M1.5 8.25h21M1.5 12h21M1.5 15.75h21M1.5 19.5h21" />
      </g>
      <ellipse cx="13" cy="10.1" rx="3.6" ry="2.6" transform="rotate(-22 13 10.1)" fill="var(--brass)" />
    </svg>
  );
}

/**
 * The Tuner and Metronome icons (the Progress bubble sits before them, in the bar only): in the app bar where there is one, otherwise a small fixed cluster in the top right
 * corner, so they are on every screen. The Metronome's window is drawn once, by the shell, so it stays open from one
 * screen to the next.
 */
function Tools({ floating, metronomeOpen, onToggleMetronome, buttonRef, windowId }: { floating: boolean; metronomeOpen: boolean; onToggleMetronome: () => void; buttonRef: RefObject<HTMLButtonElement | null>; windowId: string }) {
  return (
    <div className={floating ? 'app-tools app-tools-float' : 'app-tools'} role="group" aria-label={copy('tools.group')} data-testid="app-tools">
      <TunerButton />
      <MetronomeButton open={metronomeOpen} onToggle={onToggleMetronome} buttonRef={buttonRef} windowId={windowId} />
    </div>
  );
}

/**
 * The chrome around every screen (05 section 3.1):
 * - `full`: wordmark, centre tabs (Learn and Charts; a bottom bar on phones) and, at the right, the Progress bubble, the
 *   Tuner, the Metronome and the settings gear, in that order;
 * - `onboarding`: the brand only; the welcome screen draws its own large one and steps 2 to 5 hold Back;
 * - `loop`: no app bar and no tabs; the screen's own toolbar has Home at left;
 * - `none`: nothing, for the take.
 * Every chrome but `onboarding` carries the Tuner and Metronome icons (in the bar, or floating at the top right where
 * there is none) and the Metronome's window: the welcome screen and the set-up steps have their own microphone step,
 * and the Tuner would ask for the microphone before it explains why. They are there once set-up is done.
 * Plus the skip link, the main landmark, the document title and the screen change motion.
 */
export function Shell({ showBetaBadge = false, children }: ShellProps) {
  const route = useRoute();
  const { def } = route;
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const chrome = def.chrome;
  const [metronomeOpen, setMetronomeOpen] = useState(false);
  const metronomeButton = useRef<HTMLButtonElement>(null);
  const metronomeWindowId = useId();
  const toggleMetronome = useCallback(() => setMetronomeOpen((o) => !o), []);
  const closeMetronome = useCallback(() => setMetronomeOpen(false), []);

  // Document title follows the route.
  useEffect(() => {
    const screen = def.titleKey ? copy(def.titleKey) : route.path;
    document.title = [screen, copy('app.name')].join(' | ');
  }, [def, route.path]);

  // After a route change, put focus on <main> unless the new screen already took it (2.4.3).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // A new screen opens at its top, not at the previous screen's scroll position.
    const page = document.scrollingElement;
    if (page) page.scrollTop = 0;
    const main = mainRef.current;
    // A tool window the player is using keeps its focus too.
    const keep = main?.contains(document.activeElement) || document.activeElement?.closest('.mtr-window');
    if (main && !keep) main.focus({ preventScroll: true });
  }, [route.path, def.id]);

  const brand = (
    <>
      <WordmarkMark />
      <span className="app-brand-name">{copy('app.name')}</span>
      {showBetaBadge ? <span className="app-beta">{copy('app.beta')}</span> : null}
    </>
  );

  const tools = (floating: boolean): ReactNode => (
    <Tools floating={floating} metronomeOpen={metronomeOpen} onToggleMetronome={toggleMetronome} buttonRef={metronomeButton} windowId={metronomeWindowId} />
  );

  return (
    <div className="app-shell" data-testid="app-placeholder" data-chrome={chrome} data-route-id={def.id}>
      <GlyphSprite />
      {def.id === 'home' ? (
        <button
          type="button"
          className="app-skip-link"
          onClick={() => document.getElementById(START_BUTTON_ID)?.focus()}
        >
          {copy('nav.skipToStart')}
        </button>
      ) : null}
      {chrome === 'full' ? (
        <header className="app-bar">
          <Link to="/" className="app-brand">
            {brand}
          </Link>
          <InstrumentChip />
          <nav className="app-tabs" aria-label={copy('app.name')}>
            {TABS.map((tab) => (
              <Link
                key={tab.id}
                to={tab.path}
                className="app-tab"
                {...(def.tab === tab.id ? { 'aria-current': 'page' as const } : {})}
              >
                <Glyph id={tab.glyph} size={22} className="app-tab-icon" />
                <span>{copy(tab.labelKey)}</span>
              </Link>
            ))}
          </nav>
          <ProgressBubble />
          {tools(false)}
          <Link
            to="/settings"
            className="app-gear"
            aria-label={copy('nav.settings')}
            {...(def.id === 'settings' ? { 'aria-current': 'page' as const } : {})}
          >
            <Glyph id="settings" />
          </Link>
        </header>
      ) : null}
      {chrome === 'onboarding' ? (
        <header className="app-bar app-bar-brand">
          <span className="app-brand">{brand}</span>
        </header>
      ) : null}
      {chrome === 'full' || chrome === 'onboarding' ? null : tools(true)}
      {chrome === 'onboarding' ? null : <MetronomeWindow open={metronomeOpen} onClose={closeMetronome} id={metronomeWindowId} returnFocus={metronomeButton} />}
      <main ref={mainRef} id="main" className="app-main" tabIndex={-1}>
        <div key={def.id} className="app-screen">
          {children}
        </div>
      </main>
    </div>
  );
}
