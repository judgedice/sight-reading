import { useEffect, useMemo, useState } from 'react';
import { buildChangesDrill } from '../../../guitar/changes.ts';
import { changesScaleRef } from '../../../session/index.ts';
import type { ChangesDrill } from '../../../core/types.ts';
import { chordsCopy, type ChordsKey } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { SegmentedControl } from '../../../ui/components/form/SegmentedControl.tsx';
import { useNavigate } from '../../router.tsx';
import { KV_CHART_TEMPO_PREFIX } from '../../../store/keys.ts';
import { clampDrillBpm, DRILL_BPM, DRILL_BPM_MAX, DRILL_BPM_MIN, drillSections, type DrillSection } from './changes.ts';
import type { Row } from './model.ts';
import { useChordsServices, type ChartInstrument } from './services.ts';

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
  const kv = useChordsServices().videos.kv;
  // The chart's own tempo, kept under its id; a chart that has none (an older one) opens at 60.
  const [bpm, setBpm] = useState(DRILL_BPM);
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    kv.get(KV_CHART_TEMPO_PREFIX + chartId).then(
      (v) => {
        const n = typeof v === 'number' ? clampDrillBpm(v) : null;
        if (live && n !== null) setBpm(n);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [kv, chartId]);
  const choose = (v: number): void => {
    const n = clampDrillBpm(v);
    if (n === null) return;
    setBpm(n);
    kv.set(KV_CHART_TEMPO_PREFIX + chartId, n).catch(() => undefined);
  };
  const commit = (): void => {
    if (draft !== null && draft.trim() !== '') choose(Number(draft));
    setDraft(null);
  };
  const sections = useMemo(() => drillSections(rows), [rows]);
  const [drill, setDrill] = useState<ChangesDrill>('chord-tones');
  const [part, setPart] = useState(sections[0]?.id ?? '0');
  const section = sections.find((s) => s.id === part) ?? sections[0];
  const range = instrument.drillRange;
  const start = (): void => {
    if (!section || !range) return;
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
    onStart(changesScaleRef(changes), bpm);
    navigate('/practice/scan');
  };
  return (
    <section className="ch-changes" data-testid="play-changes" aria-labelledby="ch-changes-h">
      <div className="ch-listhead">
        <h2 id="ch-changes-h" className="ch-h2">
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
            <div className="ch-control">
              <span className="ch-control-label" id="ch-changes-tempo">
                {`${chordsCopy('chords.changes.tempoLabel')}, ${chordsCopy('chords.changes.tempoUnit')}`}
              </span>
              <div className="ch-tempo" role="group" aria-labelledby="ch-changes-tempo">
                <Button label="−" aria-label={chordsCopy('chords.changes.slower')} variant="secondary" size="compact" disabled={bpm <= DRILL_BPM_MIN} onClick={() => choose(bpm - 1)} data-testid="changes-slower" />
                <input
                  className="ch-tempo-number"
                  type="number"
                  inputMode="numeric"
                  aria-labelledby="ch-changes-tempo"
                  data-testid="changes-bpm"
                  min={DRILL_BPM_MIN}
                  max={DRILL_BPM_MAX}
                  value={draft ?? String(bpm)}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commit();
                  }}
                />
                <Button label="+" aria-label={chordsCopy('chords.changes.faster')} variant="secondary" size="compact" disabled={bpm >= DRILL_BPM_MAX} onClick={() => choose(bpm + 1)} data-testid="changes-faster" />
              </div>
            </div>
          </div>
          <p className="ch-meta" data-testid="changes-summary">
            {`${partLabel(section, sections.length === 1)}. ${chordsCopy(`chords.changes.drill.${drill}.hint` as ChordsKey)} ${chordsCopy('chords.changes.tempo', { bpm })}`}
          </p>
          <div>
            <Button label={chordsCopy('chords.changes.start')} variant="primary" onClick={start} data-testid="changes-start" />
          </div>
        </>
      )}
    </section>
  );
}
