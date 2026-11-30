import { fretText, toChordDiagram } from '../../../guitar/index.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { ChordBox } from './ChordBox.tsx';
import { cells, noShapeText, voicingText, type Row } from './model.ts';

/** The Chart view: bars in a compact grid, four to a row, each chord with its box. This is what prints. */
export function ChartGrid({ rows }: { rows: readonly Row[] }) {
  return (
    <ol className="ch-grid" data-testid="chart-grid" aria-label={chordsCopy('chords.grid.heading')}>
      {cells(rows).map((cell) => (
        <li key={cell.key} className="ch-cell" data-testid="chart-cell">
          {cell.barNumber !== null ? <span className="ch-cell-bar">{chordsCopy('chords.grid.bar', { n: cell.barNumber })}</span> : <span className="ch-cell-bar">{chordsCopy('chords.grid.unlabelled', { n: cell.rows[0]!.number })}</span>}
          <div className="ch-cell-chords">
            {cell.rows.map((row) => {
              const v = row.step?.voicing ?? null;
              return (
                <figure key={row.chord.id} className="ch-cell-chord" data-testid="chart-chord">
                  <figcaption className="ch-cell-symbol">{row.display || chordsCopy('chords.row.unset')}</figcaption>
                  {v && row.parsed ? (
                    <>
                      <ChordBox diagram={toChordDiagram(v)} label={voicingText(v, row.parsed)} className="ch-box-grid" />
                      <span className="ch-frets">{fretText(v)}</span>
                    </>
                  ) : (
                    <span className="ch-note">{noShapeText(row)}</span>
                  )}
                </figure>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
}
