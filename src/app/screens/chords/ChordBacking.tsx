import { useSyncExternalStore } from 'react';
import type { ChangesBackingChord } from '../../../core/types.ts';
import type { DrillChord } from '../../../guitar/changes.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Toggle } from '../../../ui/components/form/Toggle.tsx';
import { chordBacking } from './changes.ts';
import { useChordsServices, type BackingChoice } from './services.ts';

const NONE: BackingChoice = { on: false, speakers: false };
const noSubscribe = (): (() => void) => () => undefined;
const none = (): BackingChoice => NONE;

/** The backing a drill of these chords starts with: its block chords when the switch is on, else nothing. */
export function useDrillBacking(): (chords: readonly DrillChord[]) => ChangesBackingChord[] | undefined {
  const backing = useChordsServices().changesBacking;
  return (chords) => (backing?.get().on ? chordBacking(chords) : undefined);
}

/**
 * "Chord backing" in Play the changes: the drill's chords, quietly, behind the try. Its own component so the panel holds
 * one line for it. On speakers it says what the microphone will hear, whichever way the switch is set.
 */
export function ChordBackingSwitch() {
  const backing = useChordsServices().changesBacking;
  const choice = useSyncExternalStore(backing?.subscribe ?? noSubscribe, backing?.get ?? none);
  if (!backing) return null;
  const note = choice.speakers ? chordsCopy(choice.on ? 'chords.changes.backing.speakersOn' : 'chords.changes.backing.speakersOff') : chordsCopy('chords.changes.backing.hint');
  return (
    <div className="ch-control" data-testid="changes-backing">
      <Toggle checked={choice.on} label={chordsCopy('chords.changes.backing')} onChange={(on) => backing.set(on)} describedBy="ch-changes-backing-note" />
      <p id="ch-changes-backing-note" className="ch-meta" data-testid="changes-backing-note">
        {note}
      </p>
    </div>
  );
}
