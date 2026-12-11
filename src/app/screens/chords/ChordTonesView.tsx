import { chordNotes, prettyNote, type SymbolStyle } from '../../../guitar/index.ts';
import { chordsCopy, type ChordsKey } from '../../../ui/copy/chords.ts';
import { isEmptySlot, type Row } from './model.ts';
import type { ChartInstrument } from './services.ts';

/** The Chord tones view: each chord in order with its tones as note names written for the player's instrument. This prints too. */
export function ChordTonesView({ rows: all, instrument, style, soundingKey = null, playAll = null }: { rows: readonly Row[]; instrument: ChartInstrument; style: SymbolStyle; soundingKey?: string | null; playAll?: React.ReactNode }) {
  const concert = instrument.written.chromatic === 0 && instrument.written.diatonic === 0;
  // A slot the reader left empty is not a chord: it has no tones to show (the Page view is where it is filled).
  const rows = all.filter((r) => !isEmptySlot(r));
  return (
    <section className="ch-tones" data-testid="chord-tones" aria-labelledby="ch-tones-h">
      <div className="ch-listhead ch-chordbar">
        <h2 id="ch-tones-h" className="ch-h2">
          {chordsCopy('chords.tones.heading')}
        </h2>
        {playAll}
      </div>
      <p className="ch-meta">
        {concert ? '' : `${chordsCopy('chords.tones.forInstrument', { instrument: instrument.label })} `}
        {chordsCopy('chords.tones.guideHint')}
      </p>
      {rows.length === 0 ? <p className="ch-note">{chordsCopy('chords.chart.noChords')}</p> : null}
      <ol className="ch-tones-list">
        {rows.map((row) => (
          <li key={row.chord.id} className="ch-tones-item" data-testid="tones-chord" data-chord-id={row.chord.id} data-sounding={soundingKey === row.chord.id ? 'true' : undefined} data-new={row.reharm ? 'true' : undefined} aria-label={chordsCopy('chords.tones.chord', { n: row.number })}>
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
        <h3 className="ch-tones-symbol">{row.chord.symbol.trim()}</h3>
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
      <ul className="ch-tones-notes" aria-label={chordsCopy('chords.tones.notes', { name: n.symbol })}>
        {n.tones.map((t) => (
          <li key={t.degree} className="ch-tone" data-guide={t.guide ? 'true' : undefined} data-testid="tone">
            <span className="ch-tone-name">{prettyNote(t.name)}</span>
            <ToneDegree degree={chordsCopy(`chords.tones.degree.${t.degree}` as ChordsKey)} guide={t.guide ? chordsCopy('chords.tones.guide').toLowerCase() : null} />
          </li>
        ))}
      </ul>
      {n.bass ? <p className="ch-meta">{chordsCopy('chords.tones.bass', { note: prettyNote(n.bass) })}</p> : null}
    </>
  );
}

/**
 * "Flat seventh, guide tone": the comma stays with the word before it (round 4), so a narrow tile breaks the label at the
 * spaces ("Flat seventh," then "guide tone") and never starts a line with a comma.
 */
export function ToneDegree({ degree, guide }: { degree: string; guide: string | null }) {
  if (guide === null) return <span className="ch-tone-degree">{degree}</span>;
  const cut = degree.lastIndexOf(' ') + 1;
  return (
    <span className="ch-tone-degree">
      {degree.slice(0, cut)}
      <span className="ch-tone-keep">{`${degree.slice(cut)},`}</span>
      {' '}
      <span className="ch-tone-guide">{guide}</span>
    </span>
  );
}
