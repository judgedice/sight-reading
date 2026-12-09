import { chordNotes, prettyNote, type SymbolStyle } from '../../../guitar/index.ts';
import { chordsCopy, type ChordsKey } from '../../../ui/copy/chords.ts';
import type { Row } from './model.ts';
import type { ChartInstrument } from './services.ts';

/** The Chord tones view: each chord in order with its tones as note names written for the player's instrument. This prints too. */
export function ChordTonesView({ rows, instrument, style }: { rows: readonly Row[]; instrument: ChartInstrument; style: SymbolStyle }) {
  const concert = instrument.written.chromatic === 0 && instrument.written.diatonic === 0;
  return (
    <section className="ch-tones" data-testid="chord-tones" aria-labelledby="ch-tones-h">
      <h2 id="ch-tones-h" className="ch-h2">
        {chordsCopy('chords.tones.heading')}
      </h2>
      <p className="ch-meta">
        {concert ? chordsCopy('chords.tones.forConcert') : chordsCopy('chords.tones.forInstrument', { instrument: instrument.label })} {chordsCopy('chords.tones.guideHint')}
      </p>
      {rows.length === 0 ? <p className="ch-note">{chordsCopy('chords.chart.noChords')}</p> : null}
      <ol className="ch-tones-list">
        {rows.map((row) => (
          <li key={row.chord.id} className="ch-tones-item" data-testid="tones-chord" data-chord-id={row.chord.id} data-new={row.reharm ? 'true' : undefined} aria-label={chordsCopy('chords.tones.chord', { n: row.number })}>
            <ToneChord row={row} instrument={instrument} style={style} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function ToneChord({ row, instrument, style }: { row: Row; instrument: ChartInstrument; style: SymbolStyle }) {
  const parsed = row.parsed;
  if (!parsed) {
    return (
      <>
        <h3 className="ch-tones-symbol">{row.chord.symbol.trim() || chordsCopy('chords.row.unset')}</h3>
        <p className="ch-note" data-testid="tones-unreadable">
          {chordsCopy('chords.tones.unreadable')}
        </p>
      </>
    );
  }
  if (parsed.kind === 'no-chord') {
    return (
      <>
        <h3 className="ch-tones-symbol">{row.display}</h3>
        <p className="ch-note">{chordsCopy('chords.tones.noChord')}</p>
      </>
    );
  }
  const n = chordNotes(parsed, instrument.written, style, row.lead);
  return (
    <>
      <h3 className="ch-tones-symbol" data-testid="tones-symbol">
        {n.symbol}
      </h3>
      {row.reharm ? (
        <p className="ch-meta ch-tones-new" data-testid="tones-new">
          {chordsCopy('chords.reharm.tag', { rule: chordsCopy(`chords.reharm.rule.${row.reharm}` as ChordsKey) })}
        </p>
      ) : null}
      {n.transposed ? (
        <p className="ch-meta ch-tones-concert" data-testid="tones-concert">
          {chordsCopy('chords.tones.concert', { symbol: n.concertSymbol })}
        </p>
      ) : null}
      <ul className="ch-tones-notes" aria-label={chordsCopy('chords.tones.notes', { name: n.symbol })}>
        {n.tones.map((t) => (
          <li key={t.degree} className="ch-tone" data-guide={t.guide ? 'true' : undefined} data-testid="tone">
            <span className="ch-tone-name">{prettyNote(t.name)}</span>
            <span className="ch-tone-degree">
              {chordsCopy(`chords.tones.degree.${t.degree}` as ChordsKey)}
              {t.guide ? <span className="ch-tone-guide">{`, ${chordsCopy('chords.tones.guide').toLowerCase()}`}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {n.bass ? <p className="ch-meta">{chordsCopy('chords.tones.bass', { note: prettyNote(n.bass) })}</p> : null}
    </>
  );
}
