import { useId, useState } from 'react';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { parseTyped, type TypedChord } from './model.ts';

export interface TypedEntryProps {
  onAdd(chords: TypedChord[]): void;
  /** Focus the field when it first shows (a chart with no chords). */
  autoFocus?: boolean;
}

/** "Type the chords in order": plain text such as `Em7b5 A7 | Cm7 F7`, checked as you type. */
export function TypedEntry({ onAdd, autoFocus = false }: TypedEntryProps) {
  const [text, setText] = useState('');
  const fieldId = useId();
  const helpId = useId();
  const { chords, problems } = parseTyped(text);
  const first = problems[0];
  const add = (): void => {
    if (chords.length === 0 || problems.length > 0) return;
    onAdd(chords);
    setText('');
  };
  return (
    <div className="ch-typed" data-testid="chords-typed">
      <label className="ch-label" htmlFor={fieldId}>
        {chordsCopy('chords.type.field')}
      </label>
      <textarea
        id={fieldId}
        className="ch-input ch-textarea"
        rows={3}
        value={text}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-describedby={helpId}
        aria-invalid={first ? 'true' : undefined}
        onChange={(e) => setText(e.target.value)}
      />
      <p id={helpId} className="ch-note" aria-live="polite" data-state={first ? 'error' : undefined}>
        {first ? chordsCopy('chords.type.problem', { token: first.token, message: first.message }) : text.trim() === '' ? chordsCopy('chords.type.help') : chordsCopy('chords.type.count', { n: chords.length })}
      </p>
      <Button label={chordsCopy('chords.type.add')} variant="primary" disabled={chords.length === 0 || problems.length > 0} onClick={add} />
    </div>
  );
}
