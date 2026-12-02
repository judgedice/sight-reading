import type { CSSProperties } from 'react';
import type { ChordDiagram } from '../../../guitar/index.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import type { Lit } from './PlayButton.tsx';

/** Geometry of the box in SVG units. Strings run left to right from the lowest, five fret rows go down. */
const LEFT = 25;
const STRING_GAP = 12.2;
const TOP = 25;
const ROW = 15;
const DOT = 5.7;
const WIDTH = 100;

const sx = (string: number): number => LEFT + string * STRING_GAP;

export interface ChordBoxProps {
  diagram: ChordDiagram;
  /** The text alternative: the shape in words (`describeVoicing`) with the chord's spoken name. */
  label: string;
  className?: string;
  /** Set while this shape sounds: the dots light in strum order, or all at once under reduced motion. */
  lit?: Lit | null;
}

/**
 * A standard chord box (strings vertical, low string left): x and o above the nut, the nut or a base-fret label, finger
 * numbers inside the dots and a bar for a barre. Colours come from the theme tokens in chords.css, so it reads in both
 * themes and prints in black on white.
 */
export function ChordBox({ diagram, label, className, lit = null }: ChordBoxProps) {
  const rows = diagram.rows;
  const bottom = TOP + rows * ROW;
  const height = bottom + 5;
  const right = sx(diagram.strings - 1);
  const nut = diagram.baseFret === 1;
  // Each string lights when its note starts: the delay is the strum's own start time for that string.
  const at = (string: number): CSSProperties | undefined => {
    const n = lit?.strum.find((x) => x.string === string);
    return lit && !lit.reduced ? ({ '--ch-lit-delay': `${n?.startSec ?? 0}s` } as CSSProperties) : undefined;
  };
  const run = lit?.run ?? 0;
  return (
    <svg className={['ch-box', className].filter(Boolean).join(' ')} viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={label} focusable="false" data-lit={lit ? (lit.reduced ? 'static' : 'strum') : undefined}>
      {/* Strings and frets. */}
      {Array.from({ length: diagram.strings }, (_, s) => (
        <line key={`s${s}`} className="ch-box-line" x1={sx(s)} y1={TOP} x2={sx(s)} y2={bottom} />
      ))}
      {Array.from({ length: rows }, (_, r) => (
        <line key={`f${r}`} className="ch-box-line" x1={LEFT} y1={TOP + (r + 1) * ROW} x2={right} y2={TOP + (r + 1) * ROW} />
      ))}
      {nut ? <rect className="ch-box-nut" x={LEFT - 0.6} y={TOP - 3.4} width={right - LEFT + 1.2} height={3.4} /> : <line className="ch-box-line" x1={LEFT} y1={TOP} x2={right} y2={TOP} />}
      {nut ? null : (
        <text className="ch-box-fret" fontSize={9} x={LEFT - DOT - 3} y={TOP + ROW / 2 + 3} textAnchor="end">
          {chordsCopy('chords.diagram.baseFret', { n: diagram.baseFret })}
        </text>
      )}
      {/* Unplayed and open strings above the nut. */}
      {diagram.mutes.map((s) => (
        <path key={`x${s}`} className="ch-box-mark" d={`M${sx(s) - 3.2} ${TOP - 15.2}l6.4 6.4m0-6.4l-6.4 6.4`} />
      ))}
      {diagram.opens.map((s) => (
        <circle key={`o${s}-${run}`} className="ch-box-mark ch-box-open" style={at(s)} cx={sx(s)} cy={TOP - 12} r={3.3} />
      ))}
      {/* A barre is one bar behind the dots it covers. */}
      {diagram.barres.map((b) => (
        <rect
          key={`b${b.row}-${b.fromString}-${run}`}
          style={at(b.fromString)}
          className="ch-box-dot"
          x={sx(b.fromString) - DOT}
          y={TOP + (b.row - 0.5) * ROW - DOT}
          width={sx(b.toString) - sx(b.fromString) + DOT * 2}
          height={DOT * 2}
          rx={DOT}
        />
      ))}
      {diagram.dots.map((d) => (
        <g key={`d${d.string}-${run}`}>
          <circle className="ch-box-dot" style={at(d.string)} cx={sx(d.string)} cy={TOP + (d.row - 0.5) * ROW} r={DOT} />
          {d.finger !== null ? (
            <text className="ch-box-finger" fontSize={8.6} x={sx(d.string)} y={TOP + (d.row - 0.5) * ROW + 3.1} textAnchor="middle">
              {d.finger}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}
