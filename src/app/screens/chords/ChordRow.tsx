import { fingerText, fretText, outerNotes, toChordDiagram, type Voicing } from '../../../guitar/index.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import type { ChordPlayer, PlayState } from './chord-player.ts';
import { ChordBox } from './ChordBox.tsx';
import { litFor, PlayButton } from './PlayButton.tsx';
import { VideoButton, VideoPanel } from './VideoClip.tsx';
import { isEmptySlot, noShapeText, voicingText, type Row } from './model.ts';

export interface ChordRowProps {
  row: Row;
  active: boolean;
  isFirst: boolean;
  isLast: boolean;
  shapesOpen: boolean;
  onActivate(): void;
  onEdit(): void;
  onMove(delta: -1 | 1): void;
  onDelete(): void;
  onToggleShapes(): void;
  onPin(voicing: Voicing): void;
  onUnpin(): void;
  player: ChordPlayer;
  playState: PlayState;
  /** The player's instrument is a guitar: shapes, frets, strumming and videos show only then. */
  guitar: boolean;
}

/** One chord of the list: its symbol, its chord box and fret pattern, and the buttons to edit, reorder, delete and choose a shape. */
export function ChordRow({ row, active, isFirst, isLast, shapesOpen, onActivate, onEdit, onMove, onDelete, onToggleShapes, onPin, onUnpin, player, playState, guitar }: ChordRowProps) {
  const empty = isEmptySlot(row);
  const name = row.display || (empty ? chordsCopy('chords.row.empty') : row.chord.symbol.trim());
  const v = row.step?.voicing ?? null;
  const alternatives = row.step?.alternatives ?? [];
  const n = row.number;
  const mine = v ? { key: row.chord.id, voicing: v } : null;
  const sounding = mine !== null && playState.key === mine.key;
  const ends = v ? outerNotes(v) : null;
  return (
    <li
      className="ch-row"
      id={`chord-row-${row.chord.id}`}
      data-testid="chord-row"
      data-active={active ? 'true' : undefined}
      data-unsure={row.unsure ? 'true' : undefined}
      data-sounding={sounding ? 'true' : undefined}
      onFocusCapture={onActivate}
      onClick={onActivate}
    >
      <div className="ch-row-head">
        <span className="ch-row-num">{chordsCopy('chords.row.number', { n })}</span>
        <span className="ch-row-symbol" data-testid="chord-symbol">
          {name}
        </span>
        {row.barNumber !== null ? <span className="ch-meta">{chordsCopy('chords.row.bar', { n: row.barNumber })}</span> : null}
        {row.unsure ? <span className="ch-tag ch-tag-unsure">{chordsCopy('chords.row.unsure')}</span> : null}
        {row.pinned ? <span className="ch-tag">{chordsCopy('chords.row.pinned')}</span> : null}
      </div>
      {guitar || !row.parsed ? (
      <div className="ch-row-body">
        {v && row.parsed && guitar ? (
          <>
            <ChordBox diagram={toChordDiagram(v)} label={voicingText(v, row.parsed)} className="ch-box-list" lit={mine ? litFor(playState, mine) : null} />
            <div className="ch-shape">
              <span className="ch-frets" data-testid="chord-frets">
                {fretText(v)}
              </span>
              <span className="ch-meta">{chordsCopy('chords.row.fingers', { fingers: fingerText(v) })}</span>
              {ends ? (
                <span className="ch-meta" data-testid="chord-ends">
                  {chordsCopy('chords.row.ends', ends)}
                </span>
              ) : null}
            </div>
            {mine ? <PlayButton player={player} state={playState} item={mine} label={chordsCopy('chords.play.chord', { n, name: row.spoken })} /> : null}
            {mine ? <VideoButton itemKey={mine.key} voicing={v} parsed={row.parsed} label={chordsCopy('chords.video.buttonLabel', { n, name: row.spoken })} /> : null}
            {mine ? <VideoPanel itemKey={mine.key} voicing={v} parsed={row.parsed} name={row.spoken} boxLabel={voicingText(v, row.parsed)} lit={litFor(playState, mine)} placement="inline" /> : null}
          </>
        ) : (
          <p className="ch-note">{noShapeText(row)}</p>
        )}
      </div>
      ) : null}
      <div className="ch-row-actions">
        <Button label={empty ? chordsCopy('chords.row.fill') : chordsCopy('chords.row.edit')} aria-label={empty ? chordsCopy('chords.row.fillLabel', { n }) : chordsCopy('chords.row.editLabel', { n, name })} variant="quiet" size="compact" onClick={onEdit} />
        <Button label={chordsCopy('chords.row.up')} aria-label={chordsCopy('chords.row.upLabel', { n })} variant="quiet" size="compact" disabled={isFirst} onClick={() => onMove(-1)} />
        <Button label={chordsCopy('chords.row.down')} aria-label={chordsCopy('chords.row.downLabel', { n })} variant="quiet" size="compact" disabled={isLast} onClick={() => onMove(1)} />
        <Button label={chordsCopy('chords.row.delete')} aria-label={chordsCopy('chords.row.deleteLabel', { n, name })} variant="quiet" size="compact" onClick={onDelete} />
        {row.parsed && v && guitar ? (
          <Button
            label={shapesOpen ? chordsCopy('chords.row.shapesHide') : chordsCopy('chords.row.shapes')}
            aria-label={chordsCopy('chords.row.shapesLabel', { n, name })}
            aria-expanded={shapesOpen}
            variant="tonal"
            size="compact"
            onClick={onToggleShapes}
          />
        ) : null}
        {row.pinned && guitar ? <Button label={chordsCopy('chords.row.unpin')} aria-label={chordsCopy('chords.row.unpinLabel', { n, name })} variant="secondary" size="compact" onClick={onUnpin} /> : null}
      </div>
      {shapesOpen && row.parsed && guitar ? (
        alternatives.length === 0 ? (
          <p className="ch-note">{chordsCopy('chords.row.noAlternatives')}</p>
        ) : (
          <ul className="ch-alts" aria-label={chordsCopy('chords.row.shapesLabel', { n, name })}>
            {alternatives.map((alt) => (
              <li key={alt.id} className="ch-alt" data-testid="chord-alt" data-sounding={playState.key === `${row.chord.id}#${alt.id}` ? 'true' : undefined}>
                <ChordBox diagram={toChordDiagram(alt)} label={voicingText(alt, row.parsed!)} className="ch-box-alt" lit={litFor(playState, { key: `${row.chord.id}#${alt.id}`, voicing: alt })} />
                <span className="ch-frets">{fretText(alt)}</span>
                <div className="ch-alt-actions">
                <PlayButton
                  player={player}
                  state={playState}
                  item={{ key: `${row.chord.id}#${alt.id}`, voicing: alt }}
                  label={chordsCopy('chords.play.shape', { frets: fretText(alt), n, name: row.spoken })}
                />
                <VideoButton
                  itemKey={`${row.chord.id}#${alt.id}`}
                  voicing={alt}
                  parsed={row.parsed}
                  label={chordsCopy('chords.video.buttonLabelShape', { frets: fretText(alt), n, name: row.spoken })}
                />
                <Button
                  label={chordsCopy('chords.row.useShape')}
                  aria-label={chordsCopy('chords.row.useShapeLabel', { frets: fretText(alt), n, name })}
                  variant="secondary"
                  size="compact"
                  onClick={() => onPin(alt)}
                />
                </div>
                <VideoPanel
                  itemKey={`${row.chord.id}#${alt.id}`}
                  voicing={alt}
                  parsed={row.parsed}
                  name={row.spoken}
                  boxLabel={voicingText(alt, row.parsed!)}
                  lit={litFor(playState, { key: `${row.chord.id}#${alt.id}`, voicing: alt })}
                  placement="float"
                />
              </li>
            ))}
          </ul>
        )
      ) : null}
    </li>
  );
}
