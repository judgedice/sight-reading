import { useMemo, useState } from 'react';
import { buildChangesDrill } from '../../../guitar/changes.ts';
import { chordNotes, type SymbolStyle } from '../../../guitar/index.ts';
import { changesScaleRef } from '../../../session/index.ts';
import type { ChangesDrill } from '../../../core/types.ts';
import { chordsCopy, type ChordsKey } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { SegmentedControl } from '../../../ui/components/form/SegmentedControl.tsx';
import { useNavigate } from '../../router.tsx';
import { type BarSpan } from './bar-range.ts';
import { BarRange } from './BarRange.tsx';
import { drillBars, drillSectionFor, drillSections, MAX_SECTION_BARS, type DrillSection } from './changes.ts';
import { ChordBackingSwitch, useDrillBacking } from './ChordBacking.tsx';
import type { Row } from './model.ts';
import type { ChartInstrument } from './services.ts';
import { TempoControl, useChartTempo, useFocusOnOpen } from './TempoControl.tsx';

const DRILLS: readonly ChangesDrill[] = ['roots', 'chord-tones', 'guide-tones'];

const partLabel = (s: DrillSection, whole: boolean): string =>
  whole ? chordsCopy('chords.changes.part.all', { from: s.fromBar, to: s.toBar }) : s.fromBar === s.toBar ? chordsCopy('chords.changes.part.bar', { from: s.fromBar }) : chordsCopy('chords.changes.part.bars', { from: s.fromBar, to: s.toBar });

/**
 * "Play the changes": the chart's chords as a drill for the player's instrument, run as a try. The player chooses the drill
 * and the bars (at most eight at a time); Start opens the try screen, and results and back lead to the chart.
 *
 * The panel is a column of small parts, each its own function below: the drill kind, the bars, the chords of those bars, what
 * the player will do, the options (tempo), and Start. A new option goes into `Options`, nothing else changes.
 */
export function PlayChanges({
  rows,
  instrument,
  style,
  chartId,
  chartTitle,
  tempoMarking,
  onStart,
  onClose,
}: {
  rows: readonly Row[];
  instrument: ChartInstrument;
  style: SymbolStyle;
  chartId: string;
  chartTitle: string;
  /** The tempo marking read from the page, or absent. The tempo kept for the chart wins over it. */
  tempoMarking?: number | undefined;
  onStart: (ref: ReturnType<typeof changesScaleRef>, bpm: number) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  // The chart's own tempo, shared with Reharmonize: null until it has been read, so Start never uses a tempo that was not chosen.
  const tempo = useChartTempo(chartId, tempoMarking);
  const bpm = tempo.bpm;
  const heading = useFocusOnOpen();
  const bars = useMemo(() => drillBars(rows), [rows]);
  // Until the player moves a handle, the range is the first part of the chart (up to eight bars, cut at the end of a line).
  const [range, setRange] = useState<BarSpan | null>(null);
  const defaults = useMemo((): BarSpan | null => {
    const first = drillSections(rows)[0];
    if (!first) return null;
    return { from: first.fromBar, to: [...bars].reverse().find((b) => b <= first.toBar) ?? first.fromBar };
  }, [rows, bars]);
  const span = range && bars.includes(range.from) && bars.includes(range.to) ? range : defaults;
  const section = span ? drillSectionFor(rows, span.from, span.to) : null;
  const whole = section !== null && section.fromBar === bars[0] && drillSections(rows).length === 1;
  const [drill, setDrill] = useState<ChangesDrill>('chord-tones');
  const range8 = instrument.drillRange;
  const backingFor = useDrillBacking();
  const start = (): void => {
    if (!section || !range8 || bpm === null) return;
    const changes = buildChangesDrill({
      chords: section.chords,
      drill,
      written: instrument.written,
      range: range8,
      chartId,
      chartTitle,
      fromBar: section.fromBar,
      toBar: section.toBar,
    });
    const backing = backingFor(section.chords);
    onStart(changesScaleRef(backing ? { ...changes, backing } : changes), bpm);
    navigate('/practice/scan');
  };
  return (
    <section className="ch-changes" data-testid="play-changes" aria-labelledby="ch-changes-h">
      <div className="ch-listhead">
        <h2 id="ch-changes-h" className="ch-h2" tabIndex={-1} ref={heading}>
          {chordsCopy('chords.changes.heading')}
        </h2>
        <Button label={chordsCopy('chords.changes.close')} variant="quiet" size="compact" onClick={onClose} />
      </div>
      {!section || !span ? (
        <p className="ch-note" data-testid="changes-none">
          {chordsCopy('chords.changes.none')}
        </p>
      ) : (
        <>
          <p className="ch-meta">{chordsCopy('chords.changes.intro', { instrument: instrument.label })}</p>
          <div className="ch-controls">
            <DrillKind drill={drill} onChange={setDrill} />
            {bars.length > 1 ? (
              <div className="ch-control ch-control-range">
                <span className="ch-control-label">{chordsCopy('chords.range.label')}</span>
                <BarRange bars={bars} from={span.from} to={span.to} maxBars={MAX_SECTION_BARS} onChange={setRange} testId="changes-range" />
              </div>
            ) : null}
            <Options
              tempo={
                <>
                  <TempoControl tempo={tempo} testId="changes" labelId="ch-changes-tempo" />
                  <ChordBackingSwitch />
                </>
              }
            />
          </div>
          <Chords section={section} instrument={instrument} style={style} />
          <p className="ch-meta" data-testid="changes-what">
            {chordsCopy(`chords.changes.what.${drill}` as ChordsKey)}
          </p>
          <p className="ch-meta" data-testid="changes-summary">
            {`${partLabel(section, whole)}.${bpm === null ? '' : ` ${chordsCopy('chords.changes.tempo', { bpm })}`}`}
          </p>
          <div>
            <Button label={chordsCopy('chords.changes.start')} variant="primary" onClick={start} disabled={bpm === null} data-testid="changes-start" />
          </div>
        </>
      )}
    </section>
  );
}

function DrillKind({ drill, onChange }: { drill: ChangesDrill; onChange: (d: ChangesDrill) => void }) {
  return (
    <div className="ch-control">
      <span className="ch-control-label">{chordsCopy('chords.changes.drill')}</span>
      <SegmentedControl<ChangesDrill>
        ariaLabel={chordsCopy('chords.changes.drill')}
        value={drill}
        onChange={onChange}
        options={DRILLS.map((d) => ({ value: d, label: chordsCopy(`chords.changes.drill.${d}` as ChordsKey), tooltip: chordsCopy(`chords.changes.drill.${d}.hint` as ChordsKey) }))}
      />
    </div>
  );
}

/** What else the drill can be set to. Today the tempo; further options (the chord backing) join the same row. */
function Options({ tempo }: { tempo: React.ReactNode }) {
  return <>{tempo}</>;
}

/** The chords of the chosen bars, as the player's instrument writes them. */
function Chords({ section, instrument, style }: { section: DrillSection; instrument: ChartInstrument; style: SymbolStyle }) {
  return (
    <div className="ch-changes-chords" data-testid="changes-chords">
      <span className="ch-control-label">{chordsCopy('chords.changes.chords')}</span>
      <ol className="ch-changes-chordlist">
        {section.chords.map((c, i) => (
          <li key={i} className="ch-changes-chord" data-testid="changes-chord">
            {chordNotes(c.chord, instrument.written, style, c.lead).symbol}
          </li>
        ))}
      </ol>
    </div>
  );
}
