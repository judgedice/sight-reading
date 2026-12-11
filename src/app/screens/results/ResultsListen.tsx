/**
 * Listen on results (05 sections 8.11 and 9.3, designer's note 10, 06 section 6.15): the live caption ("Playing bar n
 * of m" while it plays, "From bar n" for a tapped bar), Listen at the take's tempo and "Slower" beside it at 75%. Each
 * button reads "Stop" with the stop icon on a brass edge while its own sound plays. The screen's one polite region
 * says "Stopped"; bars are not announced.
 */
import { useMemo, useSyncExternalStore } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { idleSoundView, type SoundView } from '../../../session/index.ts';
import { LiveCaption } from '../../../ui/components/sounds/index.ts';
import { Button } from '../../../ui/components/form/index.ts';
import { Glyph } from '../../../ui/primitives/index.ts';
import { text } from './text.ts';

const IDLE = idleSoundView();
const NO_SOUNDS = { getState: (): SoundView => IDLE, subscribe: () => () => undefined };

/** The sound store as it concerns the excerpt on screen: a stored attempt's sound (history) reads as idle here. */
export function useResultsSound(sounds: StoreApi<SoundView> | undefined): SoundView {
  const store = sounds ?? NO_SOUNDS;
  const view = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return useMemo(() => (view.attemptId === null ? view : IDLE), [view]);
}

/** Listen or Hear bar n is sounding. */
export const isListening = (s: SoundView): boolean => s.playing === 'listen' || s.playing === 'bar';

/** The caption beside the toolbar: what is sounding, a failure, or the bar Listen will start from. */
export function resultsListenCaption(sound: SoundView, fromBar: number | null): { text: string; live: boolean } | null {
  if (sound.failed) return { text: text('sound.failed'), live: true };
  const c = sound.caption;
  if (isListening(sound) && c && c.kind === 'bar') return { text: text('listen.playing', { n: c.bar, total: c.of }), live: true };
  if (!isListening(sound) && fromBar !== null && fromBar > 1) return { text: text('listen.fromBar', { n: fromBar }), live: false };
  return null;
}

export interface ResultsListenProps {
  sound: SoundView;
  fromBar: number | null;
  /** Start Listen, at 75% of the take's tempo with `slower`. */
  onListen: (slower: boolean) => void;
  onStop: () => void;
}

export function ResultsListen({ sound, fromBar, onListen, onStop }: ResultsListenProps) {
  const playing = isListening(sound);
  // Listen or Slower reads "Stop" while its own speed plays; the other one starts its speed over.
  const playingSlower = playing && sound.slower;
  const playingNormal = playing && !sound.slower;
  const caption = resultsListenCaption(sound, fromBar);
  return (
    <div className="res-listen" data-testid="listen-controls" data-playing={playing ? 'true' : 'false'}>
      {caption ? (
        caption.live ? (
          <LiveCaption failed={sound.failed}>{caption.text}</LiveCaption>
        ) : (
          <p className="res-from-bar" data-testid="from-bar">
            {caption.text}
          </p>
        )
      ) : null}
      <button
        type="button"
        className={playingSlower ? 'ui-button ui-button-secondary ui-button-compact res-listen-button res-listen-playing' : 'ui-button ui-button-secondary ui-button-compact res-listen-button'}
        data-testid="slower-button"
        data-playing={playingSlower ? 'true' : 'false'}
        onClick={playingSlower ? onStop : () => onListen(true)}
      >
        <Glyph id={playingSlower ? 'stop' : 'listen'} size={16} />
        <span>{playingSlower ? text('action.stop') : text('listen.slower')}</span>
      </button>
      <button
        type="button"
        className={playingNormal ? 'ui-button ui-button-secondary ui-button-compact res-listen-button res-listen-playing' : 'ui-button ui-button-primary ui-button-compact res-listen-button'}
        data-testid="listen-button"
        onClick={playingNormal ? onStop : () => onListen(false)}
      >
        <Glyph id={playingNormal ? 'stop' : 'listen'} size={16} />
        <span>{playingNormal ? text('action.stop') : text('action.listen')}</span>
      </button>
    </div>
  );
}

/**
 * The Stop that stays in view while Listen, Slower or "Hear bar" sounds (round 4, R-A): the toolbar's Stop scrolls away
 * with the score, so this strip sticks to the foot of the window (above the pinned action bar on a phone) for as long as
 * something sounds. It sits after the page's content, so it never covers the score at the end; the toolbar's own Stop
 * stays where the player pressed Listen.
 */
export function ResultsStopBar({ sound, fromBar, onStop }: { sound: SoundView; fromBar: number | null; onStop: () => void }) {
  if (!isListening(sound)) return null;
  const caption = resultsListenCaption(sound, fromBar);
  return (
    <div className="res-stopbar" role="group" aria-label={text('listen.stopbar.label')} data-testid="results-stopbar">
      <span className="res-stopbar-text" aria-hidden="true">
        {caption?.live ? caption.text : text('listen.stopbar.playing')}
      </span>
      <Button label={text('action.stop')} variant="primary" size="compact" icon="stop" data-testid="results-stop" onClick={onStop} />
    </div>
  );
}
