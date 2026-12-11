import { useCallback, useEffect, useRef, useState } from 'react';
import { KV_CHART_TEMPO_PREFIX } from '../../../store/keys.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { clampDrillBpm, DRILL_BPM, DRILL_BPM_MAX, DRILL_BPM_MIN } from './changes.ts';
import { useChordsServices } from './services.ts';

export interface ChartTempo {
  /** The chart's tempo in beats a minute, or null until the saved one has been read. */
  bpm: number | null;
  /** Sets the tempo (brought into range) and keeps it for the chart. */
  choose: (v: number) => void;
}

/**
 * One tempo per chart, shared by Play the changes and Reharmonize: the one the player kept for the chart; else the tempo
 * marking read from the page (`marked`); else `DRILL_BPM`. `bpm` is null until the saved value is read, so nothing starts at
 * a tempo the player did not choose.
 */
export function useChartTempo(chartId: string, marked?: number | null): ChartTempo {
  const fallback = (marked !== undefined && marked !== null ? clampDrillBpm(marked) : null) ?? DRILL_BPM;
  const kv = useChordsServices().videos.kv;
  const [state, setState] = useState<{ id: string; bpm: number } | null>(null);
  useEffect(() => {
    let live = true;
    kv.get(KV_CHART_TEMPO_PREFIX + chartId).then(
      (v) => {
        const n = typeof v === 'number' ? clampDrillBpm(v) : null;
        if (live) setState({ id: chartId, bpm: n ?? fallback });
      },
      () => {
        if (live) setState({ id: chartId, bpm: fallback });
      },
    );
    return () => {
      live = false;
    };
  }, [kv, chartId, fallback]);
  const choose = useCallback(
    (v: number): void => {
      const n = clampDrillBpm(v);
      if (n === null) return;
      setState({ id: chartId, bpm: n });
      kv.set(KV_CHART_TEMPO_PREFIX + chartId, n).catch(() => undefined);
    },
    [kv, chartId],
  );
  return { bpm: state && state.id === chartId ? state.bpm : null, choose };
}

/** The tempo as a minus button, a number and a plus button. `testId` names its three parts: `-slower`, `-bpm`, `-faster`. */
export function TempoControl({ tempo, testId, labelId }: { tempo: ChartTempo; testId: string; labelId: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const bpm = tempo.bpm;
  const commit = (): void => {
    if (draft !== null && draft.trim() !== '') tempo.choose(Number(draft));
    setDraft(null);
  };
  return (
    <div className="ch-control">
      <span className="ch-control-label" id={labelId}>
        {`${chordsCopy('chords.changes.tempoLabel')}, ${chordsCopy('chords.changes.tempoUnit')}`}
      </span>
      <div className="ch-tempo" role="group" aria-labelledby={labelId}>
        <Button label="−" aria-label={chordsCopy('chords.changes.slower')} variant="secondary" size="compact" disabled={bpm === null || bpm <= DRILL_BPM_MIN} onClick={() => bpm !== null && tempo.choose(bpm - 1)} data-testid={`${testId}-slower`} />
        <input
          className="ch-tempo-number"
          type="number"
          inputMode="numeric"
          aria-labelledby={labelId}
          data-testid={`${testId}-bpm`}
          min={DRILL_BPM_MIN}
          max={DRILL_BPM_MAX}
          disabled={bpm === null}
          value={draft ?? (bpm === null ? '' : String(bpm))}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
          }}
        />
        <Button label="+" aria-label={chordsCopy('chords.changes.faster')} variant="secondary" size="compact" disabled={bpm === null || bpm >= DRILL_BPM_MAX} onClick={() => bpm !== null && tempo.choose(bpm + 1)} data-testid={`${testId}-faster`} />
      </div>
    </div>
  );
}

/** A ref for a panel's heading that takes focus when the panel opens, so a keyboard or screen reader player lands in it. */
export function useFocusOnOpen(): React.RefObject<HTMLHeadingElement | null> {
  const ref = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}
