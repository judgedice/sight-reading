import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../../ui/components/form/Button.tsx';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { moveEnd, type BarSpan } from './bar-range.ts';

export interface BarRangeProps {
  /** The bars of the chart that can be chosen, ascending. */
  bars: readonly number[];
  from: number;
  to: number;
  /** The range is never longer than this many bars (first to last). */
  maxBars?: number;
  onChange(span: BarSpan): void;
  /** Names the control's parts for tests: `<testId>`, `<testId>-from`, `<testId>-to`, `<testId>-open`. */
  testId: string;
}

/**
 * Which bars to use: one slider with two handles (each a range input, so the arrow keys move a handle by a bar and a finger
 * drags it), and a button naming the range ("Bars 5 to 12") that opens a small panel to type the exact bars.
 */
export function BarRange({ bars, from, to, maxBars, onChange, testId }: BarRangeProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const last = Math.max(0, bars.length - 1);
  const at = (bar: number): number => Math.max(0, bars.indexOf(bar));
  const iFrom = at(from);
  const iTo = at(to);
  const frac = (i: number): number => (last === 0 ? 0 : i / last);
  const move = (end: 'from' | 'to', index: number): void => onChange(moveEnd(bars, { from, to }, end, bars[index] ?? from, maxBars));
  const name = from === to ? chordsCopy('chords.range.one', { from }) : chordsCopy('chords.range.name', { from, to });
  return (
    <div className="ch-barrange" role="group" aria-label={chordsCopy('chords.range.label')} data-testid={testId}>
      <Button
        id={`${id}-open`}
        label={name}
        variant="secondary"
        size="compact"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-label={chordsCopy('chords.range.open', { name })}
        data-testid={`${testId}-open`}
        onClick={() => setOpen(!open)}
      />
      <div className="ch-barrange-track" data-front={iFrom >= last ? 'from' : 'to'} style={{ '--ch-from-n': frac(iFrom), '--ch-to-n': frac(iTo) } as React.CSSProperties}>
        <span className="ch-barrange-fill" aria-hidden="true" />
        <input
          className="ch-barrange-input"
          type="range"
          min={0}
          max={last}
          step={1}
          value={iFrom}
          aria-label={chordsCopy('chords.range.from')}
          aria-valuetext={chordsCopy('chords.reharm.bar', { n: from })}
          data-testid={`${testId}-from`}
          onChange={(e) => move('from', Number(e.target.value))}
        />
        <input
          className="ch-barrange-input"
          type="range"
          min={0}
          max={last}
          step={1}
          value={iTo}
          aria-label={chordsCopy('chords.range.to')}
          aria-valuetext={chordsCopy('chords.reharm.bar', { n: to })}
          data-testid={`${testId}-to`}
          onChange={(e) => move('to', Number(e.target.value))}
        />
      </div>
      {open ? <ExactBars id={`${id}-panel`} bars={bars} from={from} to={to} maxBars={maxBars} onChange={onChange} onClose={() => { setOpen(false); document.getElementById(`${id}-open`)?.focus(); }} testId={testId} /> : null}
    </div>
  );
}

/** The panel for exact bars: two number fields, applied on Enter or when the field is left. */
function ExactBars({ id, bars, from, to, maxBars, onChange, onClose, testId }: { id: string; bars: readonly number[]; from: number; to: number; maxBars: number | undefined; onChange(span: BarSpan): void; onClose(): void; testId: string }) {
  const first = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  useEffect(() => first.current?.focus(), []);
  const lo = bars[0] ?? 1;
  const hi = bars[bars.length - 1] ?? 1;
  const commit = (end: 'from' | 'to'): void => {
    const text = draft[end];
    setDraft({ ...draft, [end]: null });
    if (text === null || text.trim() === '' || !Number.isFinite(Number(text))) return;
    onChange(moveEnd(bars, { from, to }, end, Number(text), maxBars));
  };
  const field = (end: 'from' | 'to', label: string, ref?: React.RefObject<HTMLInputElement | null>) => (
    <label className="ch-control">
      <span className="ch-control-label">{label}</span>
      <input
        ref={ref}
        className="ch-tempo-number"
        type="number"
        inputMode="numeric"
        min={lo}
        max={hi}
        data-testid={`${testId}-${end}-number`}
        value={draft[end] ?? String(end === 'from' ? from : to)}
        onChange={(e) => setDraft({ ...draft, [end]: e.target.value })}
        onBlur={() => commit(end)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(end);
        }}
      />
    </label>
  );
  return (
    <div
      id={id}
      className="ch-barrange-panel"
      role="group"
      aria-label={chordsCopy('chords.range.exact')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      {field('from', chordsCopy('chords.reharm.from'), first)}
      {field('to', chordsCopy('chords.reharm.to'))}
      <Button label={chordsCopy('chords.range.done')} variant="quiet" size="compact" onClick={onClose} />
    </div>
  );
}
