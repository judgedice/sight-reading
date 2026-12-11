import { fretText, outerNotes, toChordDiagram } from '../../../guitar/index.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import type { ChordPlayer, PlayState } from './chord-player.ts';
import { ChordBox } from './ChordBox.tsx';
import { litFor, PlayButton } from './PlayButton.tsx';
import { VideoButton, VideoPanel } from './VideoClip.tsx';
import { cells, isEmptySlot, noShapeText, voicingText, type Row } from './model.ts';

/** The Chart view: bars in a compact grid, four to a row, each chord with its box. This is what prints. */
export function ChartGrid({ rows, player, playState }: { rows: readonly Row[]; player: ChordPlayer; playState: PlayState }) {
  return (
    <ol className="ch-grid" data-testid="chart-grid" aria-label={chordsCopy('chords.grid.heading')}>
      {cells(rows.filter((r) => !isEmptySlot(r))).map((cell) => (
        <li key={cell.key} className="ch-cell" data-testid="chart-cell">
          {cell.barNumber !== null ? <span className="ch-cell-bar">{chordsCopy('chords.grid.bar', { n: cell.barNumber })}</span> : <span className="ch-cell-bar">{chordsCopy('chords.grid.unlabelled', { n: cell.rows[0]!.number })}</span>}
          <div className="ch-cell-chords">
            {cell.rows.map((row) => {
              const v = row.step?.voicing ?? null;
              const mine = v ? { key: row.chord.id, voicing: v } : null;
              const ends = v ? outerNotes(v) : null;
              return (
                <figure key={row.chord.id} className="ch-cell-chord" data-testid="chart-chord" data-chord-id={row.chord.id} data-sounding={mine && playState.key === mine.key ? 'true' : undefined}>
                  <figcaption className="ch-cell-symbol">{row.display || row.chord.symbol.trim()}</figcaption>
                  {v && row.parsed ? (
                    <>
                      <ChordBox diagram={toChordDiagram(v)} label={voicingText(v, row.parsed)} className="ch-box-grid" lit={mine ? litFor(playState, mine) : null} />
                      <span className="ch-frets">{fretText(v)}</span>
                      {ends ? (
                        <span className="ch-meta ch-cell-ends" data-testid="chord-ends">
                          {chordsCopy('chords.row.ends', ends)}
                        </span>
                      ) : null}
                      {mine ? (
                        <div className="ch-cell-actions">
                          <PlayButton player={player} state={playState} item={mine} label={chordsCopy('chords.play.chord', { n: row.number, name: row.spoken })} />
                          <VideoButton itemKey={mine.key} voicing={v} parsed={row.parsed} label={chordsCopy('chords.video.buttonLabel', { n: row.number, name: row.spoken })} />
                        </div>
                      ) : null}
                      {mine ? <VideoPanel itemKey={mine.key} voicing={v} parsed={row.parsed} name={row.spoken} boxLabel={voicingText(v, row.parsed)} lit={litFor(playState, mine)} placement="float" /> : null}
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
