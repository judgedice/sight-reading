import { useEffect, useRef, type CSSProperties, type MouseEvent } from 'react';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import type { ChartDoc } from '../../../store/charts.ts';
import { rowName, type Row } from './model.ts';

const nameOf = (row: Row): string =>
  rowName(row, (key, vars) => chordsCopy(key === 'box' ? 'chords.page.box' : key === 'boxNoBar' ? 'chords.page.boxNoBar' : 'chords.page.boxEmpty', vars));

export interface PageViewProps {
  doc: ChartDoc;
  rows: readonly Row[];
  imageUrl: string;
  activeId: string | null;
  /** The chord whose shape sounds now (Play all or a play button), or null. */
  soundingId: string | null;
  adding: boolean;
  /** Page width as a multiple of the pane: 1 fits it. */
  zoom: number;
  onSelect(id: string): void;
  onOpen(id: string): void;
  /** The player tapped the page where a chord was missed, at these page pixels. */
  onAddAt(x: number, y: number): void;
}

/** The page picture with a focusable button over every chord symbol, in reading order. Unsure boxes are dashed and carry a question mark. */
export function PageView({ doc, rows, imageUrl, activeId, soundingId, adding, zoom, onSelect, onOpen, onAddAt }: PageViewProps) {
  const sheet = useRef<HTMLDivElement>(null);
  const w = doc.page?.width ?? 1;
  const h = doc.page?.height ?? 1;
  // The chord picked in the list comes into view on the page (no animation).
  useEffect(() => {
    sheet.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);
  const onSheetClick = (e: MouseEvent<HTMLDivElement>): void => {
    if (!adding || e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    onAddAt(((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h);
  };
  return (
    <div className="ch-sheet-scroll">
      <div ref={sheet} className="ch-sheet" data-adding={adding ? 'true' : undefined} data-testid="chords-sheet" style={{ aspectRatio: `${w} / ${h}`, '--ch-zoom': zoom } as CSSProperties}>
        <img className="ch-sheet-img" src={imageUrl} alt="" draggable={false} />
        {/* The picture is described by the buttons over it: a name for every chord, in reading order. */}
        <div className="ch-overlay" onClick={onSheetClick} role="group" aria-label={chordsCopy('chords.page.alt')}>
          {rows.map((row) => {
            const b = row.chord.box;
            if (!b) return null;
            const label = nameOf(row);
            return (
              <button
                key={row.chord.id}
                type="button"
                className="ch-pbox"
                data-testid="page-box"
                data-active={activeId === row.chord.id ? 'true' : undefined}
                data-unsure={row.unsure ? 'true' : undefined}
                data-sounding={soundingId === row.chord.id ? 'true' : undefined}
                aria-label={row.unsure ? chordsCopy('chords.page.boxUnsure', { label }) : label}
                style={{ left: `${(b.x / w) * 100}%`, top: `${(b.y / h) * 100}%`, width: `${(b.w / w) * 100}%`, height: `${(b.h / h) * 100}%` }}
                onFocus={() => onSelect(row.chord.id)}
                onClick={() => {
                  onSelect(row.chord.id);
                  onOpen(row.chord.id);
                }}
              >
                {row.unsure ? <span className="ch-pbox-q" aria-hidden="true">{'?'}</span> : null}
                {activeId === row.chord.id ? <span className="ch-pbox-n" aria-hidden="true">{row.number}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
