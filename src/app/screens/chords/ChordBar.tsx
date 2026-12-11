import { chordNotes, type SymbolStyle } from '../../../guitar/index.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { isEmptySlot, type Row } from './model.ts';
import type { ChartInstrument } from './services.ts';

/** The chart's chords in order, as the player's instrument writes them: what Play the changes and Reharmonize work on. */
export function ChordBar({ rows: all, instrument, style }: { rows: readonly Row[]; instrument: ChartInstrument; style: SymbolStyle }) {
  const rows = all.filter((r) => !isEmptySlot(r));
  const concert = instrument.written.chromatic === 0 && instrument.written.diatonic === 0;
  return (
    <section className="ch-chordstrip" data-testid="play-chord-bar" aria-labelledby="ch-chordstrip-h">
      <h2 id="ch-chordstrip-h" className="ch-control-label">
        {concert ? chordsCopy('chords.play.bar') : chordsCopy('chords.play.barFor', { instrument: instrument.label })}
      </h2>
      <ol className="ch-changes-chordlist">
        {rows.map((r) => (
          <li key={r.chord.id} className="ch-changes-chord" data-testid="bar-chord" data-new={r.reharm ? 'true' : undefined}>
            {r.parsed && r.parsed.kind !== 'no-chord' ? chordNotes(r.parsed, instrument.written, style, r.lead).symbol : r.display}
          </li>
        ))}
      </ol>
    </section>
  );
}
