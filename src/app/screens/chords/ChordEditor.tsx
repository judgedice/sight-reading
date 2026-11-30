import { useId, useState } from 'react';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { Modal } from '../../../ui/primitives/index.ts';
import type { ChartSymbolStyle } from '../../../store/charts.ts';
import { formatChordSymbol, spokenChordName } from '../../../guitar/index.ts';
import { didYouMean, parseSymbol, type Row } from './model.ts';

export interface ChordEditorProps {
  /** The chord being edited, or null for a new one. */
  row: Row | null;
  /** Its place in the list, from 1 (a new chord: where it will go). */
  number: number;
  style: ChartSymbolStyle;
  onApply(plain: string): void;
  onDelete(): void;
  onCancel(): void;
}

function Body({ row, style, onApply, onDelete, onCancel }: Omit<ChordEditorProps, 'number'>) {
  const [text, setText] = useState(row?.chord.symbol ?? '');
  const resultId = useId();
  const fieldId = useId();
  const parsed = parseSymbol(text);
  const typed = text.trim() !== '';
  const guesses = (row?.chord.suggestions ?? []).slice(0, 4).flatMap((s) => {
    const p = parseSymbol(s.display);
    return p.ok ? [{ plain: p.plain, display: formatChordSymbol(p.chord, style) }] : [];
  });
  const corrections = !parsed.ok && typed ? didYouMean(text, style) : [];
  const apply = (): void => {
    if (parsed.ok) onApply(parsed.plain);
  };

  return (
    <>
      <div className="ch-editor">
        <label className="ch-label" htmlFor={fieldId}>
          {chordsCopy('chords.editor.field')}
        </label>
        <input
          id={fieldId}
          className="ch-input"
          type="text"
          value={text}
          data-autofocus=""
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!parsed.ok && typed ? 'true' : undefined}
          aria-describedby={resultId}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply();
            }
          }}
        />
        <p id={resultId} className="ch-result" data-state={parsed.ok ? 'ok' : typed ? 'error' : 'idle'} aria-live="polite">
          {parsed.ok
            ? parsed.chord.kind === 'no-chord'
              ? chordsCopy('chords.editor.noChord')
              : chordsCopy('chords.editor.reads', { symbol: formatChordSymbol(parsed.chord, style), name: spokenChordName(parsed.chord) })
            : typed
              ? parsed.message
              : chordsCopy('chords.editor.help')}
        </p>
        {row && row.chord.raw !== '' ? <p className="ch-note">{chordsCopy('chords.editor.raw', { raw: row.chord.raw })}</p> : null}
        {guesses.length > 0 ? (
          <div role="group" aria-label={chordsCopy('chords.editor.suggestions')} className="ch-suggest">
            <span className="ch-suggest-label">{chordsCopy('chords.editor.suggestions')}</span>
            {guesses.map((g) => (
              <Button key={g.plain} label={g.display} variant="tonal" size="compact" onClick={() => setText(g.plain)} />
            ))}
          </div>
        ) : null}
        {corrections.length > 0 ? (
          <div role="group" aria-label={chordsCopy('chords.editor.didYouMean')} className="ch-suggest">
            <span className="ch-suggest-label">{chordsCopy('chords.editor.didYouMean')}</span>
            {corrections.map((g) => (
              <Button key={g.plain} label={g.display} variant="tonal" size="compact" onClick={() => setText(g.plain)} />
            ))}
          </div>
        ) : null}
      </div>
      <div className="ch-editor-foot" data-testid="chord-editor-foot">
        {row ? <Button label={chordsCopy('chords.editor.delete')} variant="danger" onClick={onDelete} /> : null}
        <span className="ch-spacer" />
        <Button label={chordsCopy('chords.editor.cancel')} variant="secondary" onClick={onCancel} />
        <Button label={chordsCopy('chords.editor.done')} variant="primary" disabled={!parsed.ok} onClick={apply} />
      </div>
    </>
  );
}

/** The small editor opened by a box or a list row: a text field parsed as you type, the reader's guesses, and Delete. */
export function ChordEditor({ row, number, style, onApply, onDelete, onCancel }: ChordEditorProps) {
  return (
    <Modal open title={row ? chordsCopy('chords.editor.title', { n: number }) : chordsCopy('chords.editor.titleNew')} size="confirm" onClose={onCancel}>
      <Body row={row} style={style} onApply={onApply} onDelete={onDelete} onCancel={onCancel} />
    </Modal>
  );
}

