import { useMemo, useState } from 'react';
import { buildChangesDrill } from '../../../guitar/changes.ts';
import { changesScaleRef } from '../../../session/index.ts';
import type { ChangesDrill } from '../../../core/types.ts';
import { chordsCopy, type ChordsKey } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { SegmentedControl } from '../../../ui/components/form/SegmentedControl.tsx';
import { useNavigate } from '../../router.tsx';
import { ChordBackingSwitch, useDrillBacking } from './ChordBacking.tsx';
import { drillSections, type DrillSection } from './changes.ts';
import type { Row } from './model.ts';
import type { ChartInstrument } from './services.ts';
import { TempoControl, useChartTempo, useFocusOnOpen } from './TempoControl.tsx';

const DRILLS: readonly ChangesDrill[] = ['roots', 'chord-tones', 'guide-tones'];

const partLabel = (s: DrillSection, whole: boolean): string =>
  whole ? chordsCopy('chords.changes.part.all', { from: s.fromBar, to: s.toBar }) : s.fromBar === s.toBar ? chordsCopy('chords.changes.part.bar', { from: s.fromBar }) : chordsCopy('chords.changes.part.bars', { from: s.fromBar, to: s.toBar });

/**
 * "Play the changes": the chart's chords as a drill for the player's instrument, run as a try. The player chooses the drill
 * and, for a chart longer than eight bars, the part; Start opens the try screen, and results and back lead to the chart.
 */
export function PlayChanges({
  rows,
  instrument,
  chartId,
  chartTitle,
  onStart,
  onClose,
}: {
  rows: readonly Row[];
  instrument: ChartInstrument;
  chartId: string;
  chartTitle: string;
  onStart: (ref: ReturnType<typeof changesScaleRef>, bpm: number) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  // The chart's own tempo, shared with Reharmonize: null until it has been read, so Start never uses a tempo that was not chosen.
  const tempo = useChartTempo(chartId);
  const bpm = tempo.bpm;
  const heading = useFocusOnOpen();
  const sections = useMemo(() => drillSections(rows), [rows]);
  const [drill, setDrill] = useState<ChangesDrill>('chord-tones');
  const [part, setPart] = useState(sections[0]?.id ?? '0');
  const section = sections.find((s) => s.id === part) ?? sections[0];
  const range = instrument.drillRange;
  const backingFor = useDrillBacking();
  const start = (): void => {
    if (!section || !range || bpm === null) return;
    const changes = buildChangesDrill({
      chords: section.chords,
      drill,
      written: instrument.written,
      range,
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
      {!section ? (
        <p className="ch-note" data-testid="changes-none">
          {chordsCopy('chords.changes.none')}
        </p>
      ) : (
        <>
          <p className="ch-meta">{chordsCopy('chords.changes.intro', { instrument: instrument.label })}</p>
          <div className="ch-controls">
            <div className="ch-control">
              <span className="ch-control-label">{chordsCopy('chords.changes.drill')}</span>
              <SegmentedControl<ChangesDrill>
                ariaLabel={chordsCopy('chords.changes.drill')}
                value={drill}
                onChange={setDrill}
                options={DRILLS.map((d) => ({ value: d, label: chordsCopy(`chords.changes.drill.${d}` as ChordsKey), tooltip: chordsCopy(`chords.changes.drill.${d}.hint` as ChordsKey) }))}
              />
            </div>
            {sections.length > 1 ? (
              <div className="ch-control">
                <span className="ch-control-label">{chordsCopy('chords.changes.part')}</span>
                <SegmentedControl
                  ariaLabel={chordsCopy('chords.changes.part')}
                  value={section.id}
                  onChange={setPart}
                  options={sections.map((s) => ({ value: s.id, label: partLabel(s, false) }))}
                />
              </div>
            ) : null}
            <TempoControl tempo={tempo} testId="changes" labelId="ch-changes-tempo" />
            <ChordBackingSwitch />
          </div>
          <p className="ch-meta" data-testid="changes-summary">
            {`${partLabel(section, sections.length === 1)}. ${chordsCopy(`chords.changes.drill.${drill}.hint` as ChordsKey)}${bpm === null ? '' : ` ${chordsCopy('chords.changes.tempo', { bpm })}`}`}
          </p>
          <div>
            <Button label={chordsCopy('chords.changes.start')} variant="primary" onClick={start} disabled={bpm === null} data-testid="changes-start" />
          </div>
        </>
      )}
    </section>
  );
}
