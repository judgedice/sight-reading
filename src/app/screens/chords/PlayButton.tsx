import { useSyncExternalStore } from 'react';
import type { StrumNote } from '../../../guitar/index.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Glyph } from '../../../ui/primitives/index.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { chordStrum, type ChordPlayer, type PlayItem, type PlayState } from './chord-player.ts';
import type { Row } from './model.ts';
import type { ProgressionSound, ProgressionState } from './services.ts';
import { useVideosOptional } from './video-context.tsx';

/** The player's state, re-read whenever it changes. */
export function usePlayState(player: ChordPlayer): PlayState {
  return useSyncExternalStore(player.subscribe, player.getSnapshot, player.getSnapshot);
}

/** How a chord box shows that its shape sounds: the strum to light string by string, or a still highlight. */
export interface Lit {
  strum: readonly StrumNote[];
  run: number;
  reduced: boolean;
}

/** True when the player or the app asks for less movement. */
export function prefersReducedMotion(): boolean {
  try {
    if (document.documentElement.dataset['motion'] === 'reduced') return true;
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** The lighting of the box for `item` when it is the one sounding, else null. */
export function litFor(state: PlayState, item: PlayItem): Lit | null {
  return state.key === item.key ? { strum: chordStrum(item.voicing), run: state.run, reduced: prefersReducedMotion() } : null;
}

export interface PlayButtonProps {
  player: ChordPlayer;
  state: PlayState;
  item: PlayItem;
  /** The name while it is silent: "Play chord 3, C minor 7". */
  label: string;
}

/**
 * A small round play button. While its chord sounds it is Stop: the same size and place, a stop glyph and the name
 * "Stop". The state is not announced: the button's own name changes and the box lights, nothing else speaks.
 */
export function PlayButton({ player, state, item, label }: PlayButtonProps) {
  const videos = useVideosOptional();
  const sounding = state.key === item.key;
  return (
    <button
      type="button"
      className="ui-icon-button ch-play"
      data-testid="chord-play"
      data-playing={sounding ? 'true' : undefined}
      aria-label={sounding ? chordsCopy('chords.play.stop') : label}
      title={sounding ? chordsCopy('chords.play.stop') : label}
      onClick={() => {
        // One player at a time: a strum closes an open clip (and so removes its frame).
        videos?.close(false);
        player.toggle(item);
      }}
    >
      <Glyph id={sounding ? 'stop' : 'play'} size={18} />
    </button>
  );
}

export interface PlayAllButtonProps {
  player: ChordPlayer;
  state: PlayState;
  items: readonly PlayItem[];
}

/** "Play all" over the chart's chords; it turns to Stop while it runs. Starting it closes an open clip. */
export function PlayAllButton({ player, state, items }: PlayAllButtonProps) {
  const videos = useVideosOptional();
  return (
    <Button
      className="ch-playall"
      label={state.all ? chordsCopy('chords.play.stop') : chordsCopy('chords.play.all')}
      variant="secondary"
      icon={state.all ? 'stop' : 'play'}
      onClick={() => {
        videos?.close(false);
        if (state.all) player.stop();
        else player.playAll(items);
      }}
    />
  );
}

export interface PlaybackBarProps {
  player: ChordPlayer;
  state: PlayState;
  rows: readonly Row[];
  progression: ProgressionSound | undefined;
  progressionState: ProgressionState;
}

/**
 * The controls of what is sounding, kept at the foot of the window while it sounds: Play all follows the chord it is on down
 * the page, and a Stop that scrolled away would be a Stop nobody could press. It sits after the content, so it never covers
 * the last chords, and the chords carry a scroll margin the height of the bar so the one that sounds stays above it.
 */
export function PlaybackBar({ player, state, rows, progression, progressionState }: PlaybackBarProps) {
  const sounding = state.key !== null;
  const hearing = progressionState.playing;
  if (!sounding && !hearing) return null;
  const row = sounding ? rows.find((r) => r.chord.id === state.key!.split('#')[0]) : undefined;
  const text = state.all ? chordsCopy('chords.playbar.all') : row ? chordsCopy('chords.playbar.chord', { n: row.number, name: row.spoken }) : chordsCopy('chords.playbar.progression');
  return (
    <div className="ch-playbar" role="group" aria-label={chordsCopy('chords.playbar.label')} data-testid="playback-bar">
      <span className="ch-playbar-text">{text}</span>
      <Button
        label={chordsCopy('chords.playbar.stop')}
        variant="primary"
        size="compact"
        icon="stop"
        data-testid="playback-stop"
        onClick={() => {
          player.stop();
          progression?.stop();
        }}
      />
    </div>
  );
}
