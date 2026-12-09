import { useEffect, useMemo, useState } from 'react';
import { chordNotes, prettyNote, type ChordSymbol, type ReharmKey, type ReharmSuggestion, type SpellLead } from '../../../guitar/index.ts';
import type { ChartDoc, ChartReharm } from '../../../store/charts.ts';
import { chordsCopy, type ChordsKey } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { Select } from '../../../ui/components/form/Select.tsx';
import { TempoControl, useChartTempo, useFocusOnOpen } from './TempoControl.tsx';
import { useReadable } from '../scan/hooks.ts';
import { timedRows, type TimedRow } from './changes.ts';
import { parseSymbol, type Row } from './model.ts';
import {
  ALL_KEYS,
  chartBars,
  chartKeyOf,
  DEFAULT_RANGE_BARS,
  keepSuggestion,
  keyId,
  leadOf,
  newStrip,
  offered,
  originalStrip,
  rangeIndexes,
  removeKept,
  resolveKept,
  setChartKey,
  storedKey,
  stripSound,
  suggestionId,
  writtenTonic,
  type AppliedReharm,
  type StripChord,
} from './reharm.ts';
import type { ChartInstrument, ProgressionSound, ProgressionState } from './services.ts';

const AUTO = 'auto';
const IDLE: ProgressionState = { playing: false, index: null, failed: false };
const NO_SOUND = { get: (): ProgressionState => IDLE, subscribe: (): (() => void) => () => undefined };

type Which = 'original' | 'new';

/** A chord of a suggestion with its length and what it is spelled from. */
interface LedChord {
  chord: ChordSymbol;
  beats: number;
  lead?: SpellLead | undefined;
}

/**
 * Reharmonize: the chart's chords in a range of bars beside what four named rules would put there. The player hears
 * both as block chords, tries a suggestion in the new line, and keeps the ones they like inside the chart. Chord names
 * are written for the player's instrument, as the Chord tones view writes them; the chart keeps concert pitch.
 */
export function Reharmonize({
  doc,
  rows,
  instrument,
  sound,
  update,
  newId,
  onHear,
  onAnnounce,
  onClose,
}: {
  doc: ChartDoc;
  /** The chart's own rows, never the reharmonized version's. */
  rows: readonly Row[];
  instrument: ChartInstrument;
  sound: ProgressionSound | undefined;
  update: (change: (doc: ChartDoc, now: string) => ChartDoc) => void;
  newId: () => string;
  /** Called in the press that starts the block chords, before they start. */
  onHear: () => void;
  onAnnounce: (text: string) => void;
  onClose: () => void;
}) {
  const timeline = useMemo(() => timedRows(rows), [rows]);
  const bars = useMemo(() => chartBars(timeline), [timeline]);
  const keyInfo = useMemo(() => chartKeyOf(doc, timeline), [doc, timeline]);
  const kept = useMemo(() => resolveKept(timeline, doc.reharm), [timeline, doc.reharm]);
  const all = useMemo(() => offered(timeline, keyInfo.key, kept.applied), [timeline, keyInfo.key, kept.applied]);

  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  // One tempo per chart, the same one Play the changes uses. Null until it has been read; nothing is heard before that.
  const tempo = useChartTempo(doc.id);
  const bpm = tempo.bpm;
  const heading = useFocusOnOpen();
  const [tryingId, setTryingId] = useState<string | null>(null);
  const [which, setWhich] = useState<Which | null>(null);
  const state = useReadable(sound?.state ?? NO_SOUND);

  // The piano samples start loading when the panel opens, and nothing sounds after it is left.
  useEffect(() => {
    sound?.prepare();
    return () => sound?.stop();
  }, [sound]);

  const first = bars[0] ?? 1;
  const last = bars[bars.length - 1] ?? 1;
  const defaultTo = bars[Math.min(bars.length, DEFAULT_RANGE_BARS) - 1] ?? last;
  // A range the chart no longer has (bars were removed) falls back to the start of the chart.
  const from = range && bars.includes(range.from) ? range.from : first;
  const to = range && bars.includes(range.to) && range.to >= from ? range.to : Math.max(from, range ? last : defaultTo);

  const indexes = useMemo(() => rangeIndexes(timeline, from, to), [timeline, from, to]);
  const inRange = all.filter((s) => indexes.includes(s.at));
  const trying = inRange.find((s) => suggestionId(s) === tryingId) ?? null;
  const original = useMemo(() => originalStrip(timeline, indexes), [timeline, indexes]);
  const fresh = useMemo(() => newStrip(timeline, indexes, kept.applied, trying), [timeline, indexes, kept.applied, trying]);
  const changed = fresh.some((c) => c.rule !== null);

  const name = (c: ChordSymbol, lead?: SpellLead): string => chordNotes(c, instrument.written, doc.style, lead).symbol;
  /** The chords a suggestion puts in, each with what it is spelled from. */
  const withLeads = (s: ReharmSuggestion): LedChord[] => s.with.map((c, k) => ({ ...c, lead: leadOf(timeline, s, k) }));
  const keyName = (k: ReharmKey): string => {
    const concert = chordsCopy(`chords.reharm.key.${k.mode}` as ChordsKey, { tonic: prettyNote(writtenTonic(k, 0)) });
    const written = chordsCopy(`chords.reharm.key.${k.mode}` as ChordsKey, { tonic: prettyNote(writtenTonic(k, instrument.written.chromatic)) });
    return written === concert ? concert : chordsCopy('chords.reharm.key.concert', { key: written, concert });
  };
  const ruleName = (rule: ChartReharm['rule']): string => chordsCopy(`chords.reharm.rule.${rule}` as ChordsKey);
  const chordBeats = (c: LedChord): string => chordsCopy('chords.reharm.chordBeats', { symbol: name(c.chord, c.lead), n: c.beats });
  const changeText = (bar: number, old: LedChord, to: readonly LedChord[]): string =>
    chordsCopy('chords.reharm.change', { bar, from: chordBeats(old), to: to.map(chordBeats).reduce((a, b) => chordsCopy('chords.reharm.then', { first: a, next: b })) });
  const whyText = (s: ReharmSuggestion): string => {
    const old = timeline[s.at]!.chord;
    const target = s.target === null ? null : timeline[s.target]!.chord;
    const led = withLeads(s);
    const newest = led[led.length - 1]!;
    const second = led[1] ?? newest;
    return chordsCopy(`chords.reharm.why.${s.reason}` as ChordsKey, {
      old: name(old),
      new: name(newest.chord, newest.lead),
      target: target ? name(target) : '',
      two: name(second.chord, second.lead),
      five: name(newest.chord, newest.lead),
      key: keyInfo.key ? prettyNote(writtenTonic(keyInfo.key, instrument.written.chromatic)) : '',
    });
  };

  /** An out of date kept substitution: its rule, the bar it was made for and the chord it was made for, as the player's instrument writes it. */
  const staleText = (k: ChartReharm): string => {
    const bar = k.from.bar ?? timeline.find((t) => t.row.chord.id === k.from.id)?.bar;
    const parsed = parseSymbol(k.from.symbol);
    const chord = parsed.ok && parsed.chord.kind === 'chord' ? name(parsed.chord) : k.from.symbol;
    return bar === undefined ? chordsCopy('chords.reharm.staleNoBar', { rule: ruleName(k.rule), chord }) : chordsCopy('chords.reharm.stale', { rule: ruleName(k.rule), bar, chord });
  };

  const stop = (): void => {
    sound?.stop();
    setWhich(null);
  };
  const playing: Which | null = state.playing ? which : null;
  const hear = (w: Which, strip: readonly StripChord[]): void => {
    if (!sound) return;
    if (playing === w) {
      stop();
      return;
    }
    onHear();
    setWhich(w);
    if (bpm === null) return;
    void sound.play(stripSound(strip), bpm).catch(() => setWhich(null));
  };
  const change = (fn: () => void): void => {
    stop();
    fn();
  };

  const keep = (s: ReharmSuggestion): void => {
    change(() => {
      update((d, now) => keepSuggestion(d, timeline, s, newId(), now));
      setTryingId(null);
      onAnnounce(chordsCopy('chords.reharm.keptAnnounce'));
    });
  };
  const remove = (k: ChartReharm): void => {
    change(() => {
      update((d, now) => removeKept(d, k.id, now));
      onAnnounce(chordsCopy('chords.reharm.removedAnnounce'));
    });
  };

  const keptList = [...kept.applied.entries()].sort((a, b) => a[0] - b[0]);
  const barOptions = bars.map((b) => ({ value: String(b), label: chordsCopy('chords.reharm.bar', { n: b }) }));
  const keyValue = keyInfo.source === 'player' && keyInfo.key ? keyId(keyInfo.key) : AUTO;

  return (
    <section className="ch-changes ch-reharm" data-testid="reharmonize" aria-labelledby="ch-reharm-h">
      <div className="ch-listhead">
        <h2 id="ch-reharm-h" className="ch-h2" tabIndex={-1} ref={heading}>
          {chordsCopy('chords.reharm.heading')}
        </h2>
        <Button label={chordsCopy('chords.reharm.close')} variant="quiet" size="compact" onClick={onClose} />
      </div>
      {timeline.length === 0 ? (
        <p className="ch-note" data-testid="reharm-none">
          {chordsCopy('chords.reharm.none')}
        </p>
      ) : (
        <>
          <p className="ch-meta">{chordsCopy('chords.reharm.intro')}</p>
          <div className="ch-controls">
            <div className="ch-control">
              <span className="ch-control-label">{chordsCopy('chords.reharm.key')}</span>
              <Select
                ariaLabel={chordsCopy('chords.reharm.key')}
                value={keyValue}
                onChange={(v) => change(() => update((d, now) => setChartKey(d, v === AUTO ? null : storedKey(ALL_KEYS.find((k) => keyId(k) === v)!), now)))}
                options={[{ value: AUTO, label: chordsCopy('chords.reharm.key.auto') }, ...ALL_KEYS.map((k) => ({ value: keyId(k), label: keyName(k) }))]}
              />
            </div>
            <div className="ch-control">
              <span className="ch-control-label">{chordsCopy('chords.reharm.from')}</span>
              <Select ariaLabel={chordsCopy('chords.reharm.from')} value={String(from)} onChange={(v) => change(() => setRange({ from: Number(v), to: Math.max(Number(v), to) }))} options={barOptions} />
            </div>
            <div className="ch-control">
              <span className="ch-control-label">{chordsCopy('chords.reharm.to')}</span>
              <Select ariaLabel={chordsCopy('chords.reharm.to')} value={String(to)} onChange={(v) => change(() => setRange({ from: Math.min(from, Number(v)), to: Number(v) }))} options={barOptions} />
            </div>
            <TempoControl tempo={tempo} testId="reharm" labelId="ch-reharm-tempo" />
          </div>
          <p className="ch-meta" data-testid="reharm-key" data-key-source={keyInfo.source}>
            {keyInfo.key ? chordsCopy(keyInfo.source === 'player' ? 'chords.reharm.key.player' : 'chords.reharm.key.inferred', { key: keyName(keyInfo.key) }) : chordsCopy('chords.reharm.key.unknown')}
          </p>

          <div className="ch-reharm-strips">
            <Strip
              testId="reharm-original"
              title={chordsCopy('chords.reharm.original')}
              from={from}
              to={to}
              chords={original}
              name={name}
              soundingIndex={playing === 'original' ? state.index : null}
              action={sound ? <Button label={playing === 'original' ? chordsCopy('chords.reharm.stop') : chordsCopy('chords.reharm.hear.original')} variant="secondary" size="compact" icon={playing === 'original' ? 'stop' : 'play'} disabled={bpm === null} onClick={() => hear('original', original)} data-testid="reharm-hear-original" /> : null}
            />
            <Strip
              testId="reharm-new"
              title={chordsCopy('chords.reharm.new')}
              from={from}
              to={to}
              chords={fresh}
              name={name}
              ruleName={ruleName}
              soundingIndex={playing === 'new' ? state.index : null}
              note={changed ? null : chordsCopy('chords.reharm.new.same')}
              action={sound ? <Button label={playing === 'new' ? chordsCopy('chords.reharm.stop') : chordsCopy('chords.reharm.hear.new')} variant="secondary" size="compact" icon={playing === 'new' ? 'stop' : 'play'} disabled={bpm === null} onClick={() => hear('new', fresh)} data-testid="reharm-hear-new" /> : null}
            />
          </div>
          {state.failed && which !== null ? (
            <p className="ch-note" role="status">
              {chordsCopy('chords.reharm.hear.failed')}
            </p>
          ) : null}

          <h3 className="ch-reharm-h3">{chordsCopy('chords.reharm.suggestions')}</h3>
          {inRange.length === 0 ? (
            <p className="ch-note" data-testid="reharm-no-suggestions">
              {chordsCopy('chords.reharm.suggestions.none')}
            </p>
          ) : (
            <ul className="ch-reharm-list" data-testid="reharm-suggestions">
              {inRange.map((s) => {
                const id = suggestionId(s);
                const t = timeline[s.at] as TimedRow;
                const on = trying !== null && suggestionId(trying) === id;
                return (
                  <li key={id} className="ch-reharm-item" data-testid="reharm-suggestion" data-rule={s.rule} data-trying={on ? 'true' : undefined}>
                    <h4 className="ch-reharm-rule">{ruleName(s.rule)}</h4>
                    <p className="ch-reharm-change">{changeText(t.bar, t, withLeads(s))}</p>
                    <p className="ch-meta ch-reharm-why">{whyText(s)}</p>
                    <div className="ch-reharm-actions">
                      <Button
                        label={on ? chordsCopy('chords.reharm.trying') : chordsCopy('chords.reharm.try')}
                        variant={on ? 'primary' : 'secondary'}
                        size="compact"
                        aria-pressed={on}
                        aria-label={chordsCopy('chords.reharm.tryLabel', { rule: ruleName(s.rule), bar: t.bar })}
                        data-testid="reharm-try"
                        onClick={() => change(() => setTryingId(on ? null : id))}
                      />
                      <Button label={chordsCopy('chords.reharm.keep')} variant="secondary" size="compact" aria-label={chordsCopy('chords.reharm.keepLabel', { rule: ruleName(s.rule), bar: t.bar })} data-testid="reharm-keep" onClick={() => keep(s)} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <h3 className="ch-reharm-h3">{chordsCopy('chords.reharm.kept')}</h3>
          {keptList.length === 0 && kept.stale.length === 0 ? (
            <p className="ch-note" data-testid="reharm-kept-none">
              {chordsCopy('chords.reharm.kept.none')}
            </p>
          ) : (
            <ul className="ch-reharm-list" data-testid="reharm-kept">
              {keptList.map(([i, a]: [number, AppliedReharm]) => {
                const t = timeline[i] as TimedRow;
                return (
                  <li key={a.kept.id} className="ch-reharm-item" data-testid="reharm-kept-item" data-rule={a.kept.rule}>
                    <h4 className="ch-reharm-rule">{ruleName(a.kept.rule)}</h4>
                    <p className="ch-reharm-change">{changeText(t.bar, t, a.chords.map((c, k) => ({ ...c, lead: leadOf(timeline, { rule: a.kept.rule, target: a.target }, k) })))}</p>
                    <div className="ch-reharm-actions">
                      <Button label={chordsCopy('chords.reharm.remove')} variant="secondary" size="compact" aria-label={chordsCopy('chords.reharm.removeLabel', { rule: ruleName(a.kept.rule), bar: t.bar })} data-testid="reharm-remove" onClick={() => remove(a.kept)} />
                    </div>
                  </li>
                );
              })}
              {kept.stale.map((k) => (
                <li key={k.id} className="ch-reharm-item" data-testid="reharm-stale" data-rule={k.rule}>
                  <p className="ch-note">{staleText(k)}</p>
                  <div className="ch-reharm-actions">
                    <Button label={chordsCopy('chords.reharm.remove')} variant="secondary" size="compact" aria-label={chordsCopy('chords.reharm.removeStale', { rule: ruleName(k.rule) })} data-testid="reharm-remove" onClick={() => remove(k)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Strip({
  testId,
  title,
  from,
  to,
  chords,
  name,
  ruleName,
  soundingIndex,
  note = null,
  action,
}: {
  testId: string;
  title: string;
  from: number;
  to: number;
  chords: readonly StripChord[];
  name: (c: ChordSymbol, lead?: SpellLead) => string;
  ruleName?: (rule: ChartReharm['rule']) => string;
  soundingIndex: number | null;
  note?: string | null;
  action: React.ReactNode;
}) {
  return (
    <div className="ch-reharm-strip" data-testid={testId}>
      <div className="ch-listhead">
        <h3 className="ch-reharm-h3">{title}</h3>
        {action}
      </div>
      <ol className="ch-reharm-chords" aria-label={chordsCopy('chords.reharm.strip', { name: title, from, to })}>
        {chords.map((c, i) => (
          <li key={i} className="ch-reharm-chord" data-testid="reharm-chord" data-new={c.rule ? 'true' : undefined} data-trying={c.trying ? 'true' : undefined} data-sounding={soundingIndex === i ? 'true' : undefined} data-bar-start={i === 0 || chords[i - 1]!.bar !== c.bar ? 'true' : undefined}>
            <span className="ch-reharm-symbol">{name(c.chord, c.lead)}</span>
            <span className="ch-reharm-beats">{chordsCopy('chords.reharm.beats', { n: c.beats })}</span>
            {c.rule && ruleName ? <span className="ui-visually-hidden">{chordsCopy('chords.reharm.tag', { rule: ruleName(c.rule) })}</span> : null}
          </li>
        ))}
      </ol>
      {note ? <p className="ch-meta">{note}</p> : null}
    </div>
  );
}
