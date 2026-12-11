import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Voicing } from '../../../guitar/index.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Banner } from '../../../ui/components/containers/Banner.tsx';
import { Button } from '../../../ui/components/form/Button.tsx';
import { SegmentedControl } from '../../../ui/components/form/SegmentedControl.tsx';
import { printPage } from '../../../ui/print-page.ts';
import { Glyph } from '../../../ui/primitives/index.ts';
import type { ChartBox, ChartProfile, ChartSymbolStyle, ChartVersion } from '../../../store/charts.ts';
import { KV_CHART_VIEW } from '../../../store/keys.ts';
import { Link } from '../../router.tsx';
import { useReadable } from '../scan/hooks.ts';
import { ChartGrid } from './ChartGrid.tsx';
import { ChordBar } from './ChordBar.tsx';
import { ChordPlayer, type PlayItem } from './chord-player.ts';
import { ChordTonesView } from './ChordTonesView.tsx';
import { ChordEditor } from './ChordEditor.tsx';
import { ChordRow } from './ChordRow.tsx';
import { appendTyped, buildPlan, insertChord, lines, moveChord, pinShape, placeOnPage, removeChord, setProfile, setStyle, setSymbol, setTitle, unpinShape, type Row } from './model.ts';
import { PageView } from './PageView.tsx';
import { PlayChanges } from './PlayChanges.tsx';
import { PlayAllButton, PlaybackBar, usePlayState } from './PlayButton.tsx';
import { Reharmonize } from './Reharmonize.tsx';
import { reharmVersion, setVersion } from './reharm.ts';
import { CONCERT_INSTRUMENT, useChordsServices, type ChartInstrument, type ProgressionState } from './services.ts';
import { TypedEntry } from './TypedEntry.tsx';
import { useChart } from './use-chart.ts';
import { VideoProvider } from './video-context.tsx';

type View = 'tones' | 'chart' | 'page';
const VIEWS: readonly View[] = ['tones', 'chart', 'page'];
const isView = (v: unknown): v is View => typeof v === 'string' && (VIEWS as readonly string[]).includes(v);

const IDLE_PROGRESSION: ProgressionState = { playing: false, index: null, failed: false };
const NO_PROGRESSION = { get: (): ProgressionState => IDLE_PROGRESSION, subscribe: (): (() => void) => () => undefined };
const NO_INSTRUMENT = { get: (): ChartInstrument => CONCERT_INSTRUMENT, subscribe: (): (() => void) => () => undefined };

/** The view a chart opens in until the player chooses one: chord tones, or the guitar shapes for a guitarist. */
export const defaultView = (i: ChartInstrument): View => (i.guitar ? 'chart' : 'tones');
/** What the editor is open on: a chord, or a new chord not yet in the list. */
type Editing = { kind: 'chord'; id: string } | { kind: 'new'; id: string; at: number; systemIndex: number; barIndex: number | null; box: ChartBox | null };

const PROFILES: readonly ChartProfile[] = ['comping', 'simple', 'full'];
const STYLES: readonly ChartSymbolStyle[] = ['jazz', 'plain'];

/**
 * One chart in one of two places (owner, 2026-12-11). `charts` (`#/charts/:id`): add and read it, with the views, the
 * editing, Print and Play all. `play` (`#/play/:id`): play over it, with Play the changes and Reharmonize.
 */
export type ChartMode = 'charts' | 'play';

export function ChartScreen({ id, mode }: { id: string; mode: ChartMode }) {
  const playMode = mode === 'play';
  const svc = useChordsServices();
  const { state, imageUrl, update, saveFailed } = useChart(id);
  const instrument = useReadable(svc.instrument ?? NO_INSTRUMENT);
  // The last view the player chose is remembered on this device, for every chart.
  const [chosen, setChosen] = useState<View | null>(null);
  const [stored, setStored] = useState<View | null>(null);
  // The chart waits for the stored view, so it paints once in the right view instead of flipping from the default.
  const [storedLoaded, setStoredLoaded] = useState(false);
  useEffect(() => {
    let live = true;
    svc.videos.kv.get(KV_CHART_VIEW).then(
      (v) => {
        if (!live) return;
        if (isView(v)) setStored(v);
        setStoredLoaded(true);
      },
      () => live && setStoredLoaded(true),
    );
    return () => {
      live = false;
    };
  }, [svc.videos.kv]);
  // A chart with no chords yet shows the page and its list, where chords are added; the tones have nothing to show.
  const noChordsYet = state.status === 'ready' && state.doc.chords.length === 0;
  const wanted: View = chosen ?? (noChordsYet ? 'page' : (stored ?? defaultView(instrument)));
  // Guitar shapes are for a guitarist: any other instrument has Chord tones and the Page, and a remembered "shapes" falls back to the tones.
  const guitar = instrument.guitar;
  const view: View = wanted === 'chart' && !guitar ? 'tones' : wanted;
  const setView = (v: View): void => {
    setChosen(v);
    svc.videos.kv.set(KV_CHART_VIEW, v).catch(() => undefined);
  };
  const [printing, setPrinting] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [adding, setAdding] = useState(false);
  const [zoom, setZoom] = useState('1');
  const [shapesFor, setShapesFor] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const [changesOpen, setChangesOpen] = useState(false);
  const [reharmOpen, setReharmOpen] = useState(false);

  const doc = state.status === 'ready' ? state.doc : null;
  const built = useMemo(() => (doc ? buildPlan(doc) : null), [doc]);
  // The chart's own chords, and the same with the kept substitutions in place. The page (where chords are edited) always
  // shows the chart's own; the other views, Play the changes and Play all follow the version the player chose.
  const ownRows: readonly Row[] = built?.rows ?? [];
  const reharm = useMemo(() => (doc && built && doc.reharm.length > 0 ? reharmVersion(doc, built.rows) : null), [doc, built]);
  const hasVersion = reharm !== null && reharm.kept.applied.size > 0;
  const showReharm = hasVersion && doc?.version === 'reharm' && (playMode || view !== 'page');
  const rows: readonly Row[] = showReharm && reharm ? reharm.rows : ownRows;

  // The chord player: the guitar samples start loading when a chart opens, and nothing sounds after the screen is left.
  const player = useMemo(() => new ChordPlayer(svc.sound), [svc.sound]);
  const playState = usePlayState(player);
  useEffect(() => {
    player.prepare();
    return () => player.dispose();
  }, [player]);
  // A strummed shape and the block chords of Reharmonize never sound together: a shape is strummed in Charts and the block
  // chords are heard in Play, so the two are never on one screen.
  const progression = svc.progression;
  const progressionState = useReadable(progression?.state ?? NO_PROGRESSION);
  // "Play all" brings the chord it is on into view, only when it is off screen.
  useEffect(() => {
    if (!playState.all || playState.key === null) return;
    const id = playState.key;
    const el = document.getElementById(`chord-row-${id}`) ?? document.querySelector<HTMLElement>(`[data-chord-id="${id}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    // The floating bar holds the Stop control at the foot of the window: a chord is in view only above it.
    const floor = document.querySelector('.ch-playbar')?.getBoundingClientRect().top ?? window.innerHeight;
    if (r.top < 0 || r.bottom > floor) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [playState.all, playState.key, playState.run]);

  // Print always prints the grid, whichever view is open (the beforeprint event fires for the print button and for Ctrl+P).
  useEffect(() => {
    const before = (): void => flushSync(() => setPrinting(true));
    const after = (): void => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  // In the shell the print dialog comes from the engine, which sends no beforeprint the page can count on: the grid is shown
  // before the call and stays until the player touches the page again (the dialog has taken it over by then) or afterprint.
  const endPrintView = useRef<(() => void) | null>(null);
  useEffect(() => () => endPrintView.current?.(), []);
  const onPrint = (): void => {
    void printPage({
      before: async () => {
        flushSync(() => setPrinting(true));
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      },
      after: () => {
        const stop = (): void => {
          window.removeEventListener('pointerdown', back, true);
          window.removeEventListener('keydown', back, true);
          endPrintView.current = null;
        };
        const back = (): void => {
          stop();
          setPrinting(false);
        };
        endPrintView.current?.();
        window.addEventListener('pointerdown', back, true);
        window.addEventListener('keydown', back, true);
        endPrintView.current = stop;
      },
    });
  };

  // A change of chart starts from a clean screen.
  useEffect(() => {
    setActiveId(null);
    setEditing(null);
    setShapesFor(null);
    setAdding(false);
    setChangesOpen(false);
    setReharmOpen(false);
  }, [id]);

  if (state.status === 'loading' || (!storedLoaded && chosen === null)) {
    return (
      <div className="ch" data-testid="screen-chords-chart">
        <p className="ch-note" role="status">
          {chordsCopy('chords.chart.loading')}
        </p>
      </div>
    );
  }
  if (!doc || !built) {
    return (
      <div className="ch" data-testid="screen-chords-chart">
        <Link to={playMode ? '/play' : '/charts'} className="ch-back">
          <Glyph id="chevron-left" size={22} />
          <span>{playMode ? chordsCopy('chords.play.back') : chordsCopy('chords.chart.back')}</span>
        </Link>
        <p className="ch-note" role="status">
          {chordsCopy('chords.chart.missing')}
        </p>
      </div>
    );
  }

  // Print follows the view: the tones when they are showing, else the shapes grid.
  const shown: View = printing && view !== 'tones' ? (guitar ? 'chart' : 'tones') : view;
  const rowAt = (rid: string): Row | undefined => rows.find((r) => r.chord.id === rid);
  const total = showReharm && reharm ? reharm.plan : built.plan;
  const hasPlayable = rows.some((r) => r.parsed);
  const playItems: PlayItem[] = rows.flatMap((r) => (r.step?.voicing ? [{ key: r.chord.id, voicing: r.step.voicing }] : []));
  // "Play the changes" is offered when the app can start a drill and the instrument has a range to put the notes in.
  const canDrill = svc.startChanges !== undefined && instrument.drillRange !== undefined;
  const unsureCount = rows.filter((r) => r.unsure).length;
  const showGuess = doc.reading === 'done' && unsureCount + rows.filter((r) => r.chord.confidence !== null).length > 0;

  const onPin = (row: Row, v: Voicing): void => {
    update((d, now) => pinShape(d, row.chord.id, v.id, now));
    setAnnounce(chordsCopy('chords.row.pinnedAnnounce', { n: row.number, frets: v.id.split('-').join(' ') }));
  };
  const onUnpin = (row: Row): void => {
    update((d, now) => unpinShape(d, row.chord.id, now));
    setAnnounce(chordsCopy('chords.row.unpinnedAnnounce', { n: row.number }));
  };
  const onDelete = (row: Row): void => {
    update((d, now) => removeChord(d, row.chord.id, now));
    setAnnounce(chordsCopy('chords.row.deleted', { n: row.number }));
    setEditing(null);
    if (activeId === row.chord.id) setActiveId(null);
  };
  const onMove = (row: Row, delta: -1 | 1): void => {
    update((d, now) => moveChord(d, row.chord.id, delta, now));
    setAnnounce(chordsCopy('chords.row.moved', { n: row.number + delta }));
  };
  const startNew = (at: number, systemIndex: number, barIndex: number | null, box: ChartBox | null): void => {
    setEditing({ kind: 'new', id: svc.newId(), at, systemIndex, barIndex, box });
  };
  const applyEditor = (plain: string): void => {
    const e = editing;
    if (!e) return;
    if (e.kind === 'chord') {
      update((d, now) => setSymbol(d, e.id, plain, now));
    } else {
      update((d, now) => insertChord(d, { id: e.id, symbol: plain, systemIndex: e.systemIndex, barIndex: e.barIndex, box: e.box, confidence: null, raw: '', suggestions: [] }, e.at, now));
      setActiveId(e.id);
    }
    setEditing(null);
    setAdding(false);
  };

  // "Add a chord" in the list: after the active chord, in its place on the sheet; else at the end.
  const addFromList = (): void => {
    const idx = activeId ? doc.chords.findIndex((c) => c.id === activeId) : doc.chords.length - 1;
    const at = idx < 0 ? doc.chords.length : idx + 1;
    const ref = doc.chords[idx];
    startNew(at, ref?.systemIndex ?? 0, ref?.barIndex ?? null, null);
  };
  const editingRow = editing?.kind === 'chord' ? rowAt(editing.id) : undefined;

  const ownTitle = doc.title.trim() === '' ? chordsCopy('chords.chart.untitled') : doc.title;
  // The reharmonized version says so in print and in the name of a try.
  const printTitle = showReharm ? chordsCopy('chords.reharm.title', { title: ownTitle }) : ownTitle;
  const pageShown = shown === 'page';
  const list = (
    <section className="ch-listpane" aria-labelledby="ch-list-h">
      <div className="ch-listhead">
        <h2 id="ch-list-h" className="ch-h2">
          {chordsCopy('chords.list.chords')}
        </h2>
        <div className="ch-listhead-actions">
          {playItems.length > 0 ? <PlayAllButton player={player} state={playState} items={playItems} /> : null}
          <Button label={chordsCopy('chords.add.chord')} variant="secondary" size="compact" icon="plus" onClick={addFromList} />
        </div>
      </div>
      <div className="ch-control ch-symbols">
        <span className="ch-control-label">{chordsCopy('chords.chart.style')}</span>
        <SegmentedControl<ChartSymbolStyle>
          ariaLabel={chordsCopy('chords.chart.style')}
          value={doc.style}
          onChange={(s) => update((d, now) => setStyle(d, s, now))}
          options={STYLES.map((s) => ({ value: s, label: chordsCopy(`chords.chart.style.${s}`) }))}
        />
      </div>
      {rows.length === 0 ? <p className="ch-note">{chordsCopy('chords.chart.noChords')}</p> : null}
      {lines(rows).map((line) => (
        <div key={line.systemIndex} className="ch-line" role="group" aria-label={chordsCopy('chords.row.line', { n: line.systemIndex + 1 })}>
          <h3 className="ch-line-h">{chordsCopy('chords.row.line', { n: line.systemIndex + 1 })}</h3>
          <ul className="ch-rows">
            {line.rows.map((row) => (
              <ChordRow
                key={row.chord.id}
                row={row}
                active={activeId === row.chord.id}
                isFirst={row.number === 1}
                isLast={row.number === rows.length}
                shapesOpen={shapesFor === row.chord.id}
                onActivate={() => setActiveId(row.chord.id)}
                onEdit={() => setEditing({ kind: 'chord', id: row.chord.id })}
                onMove={(d) => onMove(row, d)}
                onDelete={() => onDelete(row)}
                onToggleShapes={() => setShapesFor(shapesFor === row.chord.id ? null : row.chord.id)}
                onPin={(v) => onPin(row, v)}
                onUnpin={() => onUnpin(row)}
                player={player}
                playState={playState}
                guitar={guitar}
              />
            ))}
          </ul>
        </div>
      ))}
      <TypedEntry autoFocus={doc.reading !== 'done' && doc.chords.length === 0} onAdd={(typed) => update((d, now) => ({ ...appendTyped(d, typed, svc.newId), updatedAt: now }))} />
    </section>
  );

  const versionSwitch =
    hasVersion && (playMode || view !== 'page') ? (
      <div className="ch-control">
        <span className="ch-control-label">{chordsCopy('chords.reharm.version')}</span>
        <SegmentedControl<ChartVersion>
          ariaLabel={chordsCopy('chords.reharm.version')}
          value={doc.version}
          onChange={(v) => update((d, now) => setVersion(d, v, now))}
          options={[
            { value: 'original', label: chordsCopy('chords.reharm.version.original') },
            { value: 'reharm', label: chordsCopy('chords.reharm.version.reharm') },
          ]}
        />
      </div>
    ) : null;
  const banners = (
    <>
      {total.ignoredPins.length > 0 && !playMode ? <Banner tone="info" text={chordsCopy('chords.chart.ignoredPin')} /> : null}
      {playState.failed ? <Banner tone="caution" text={chordsCopy('chords.play.error')} /> : null}
      {saveFailed ? <Banner tone="caution" text={chordsCopy('chords.add.error.save')} /> : null}
      {!playMode && doc.reading === 'cancelled' && doc.chords.length === 0 ? <Banner tone="info" text={chordsCopy('chords.notice.cancelled')} /> : null}
      {!playMode && doc.reading === 'failed' && doc.chords.length === 0 ? <Banner tone="caution" text={chordsCopy('chords.notice.failed')} /> : null}
      {!playMode && doc.reading === 'empty' && doc.chords.length === 0 ? <Banner tone="info" text={chordsCopy('chords.notice.empty')} /> : null}
      {!playMode && doc.page && !doc.page.hasImage ? <Banner tone="info" text={chordsCopy('chords.notice.noImage')} /> : null}
      {!playMode && showGuess ? <p className="ch-note ch-guess">{chordsCopy('chords.notice.guess')}</p> : null}
    </>
  );

  if (playMode) {
    return (
      <VideoProvider services={svc.videos} player={player}>
        <div className="ch ch-playscreen" data-testid="screen-chords-chart" data-mode="play">
          <div className="ch-bar">
            <Link to="/play" className="ch-back">
              <Glyph id="chevron-left" size={22} />
              <span>{chordsCopy('chords.play.back')}</span>
            </Link>
            <Link to={`/charts/${encodeURIComponent(id)}`} className="ch-bar-link" data-testid="open-in-charts">
              {chordsCopy('chords.play.openChart')}
            </Link>
          </div>
          <header className="ch-head">
            <h1 className="ch-h1 ch-play-title" data-testid="play-title">
              {ownTitle}
            </h1>
          </header>
          {hasPlayable ? (
            <>
              <ChordBar rows={rows} instrument={instrument} style={doc.style} />
              <div className="ch-controls ch-play-controls">
                {versionSwitch}
                {canDrill ? (
                  <Button
                    label={chordsCopy('chords.changes.button')}
                    variant={changesOpen ? 'primary' : 'secondary'}
                    aria-expanded={changesOpen}
                    data-testid="play-changes-button"
                    onClick={() => {
                      setChangesOpen(!changesOpen);
                      setReharmOpen(false);
                    }}
                  />
                ) : null}
                <Button
                  label={chordsCopy('chords.reharm.button')}
                  variant={reharmOpen ? 'primary' : 'secondary'}
                  aria-expanded={reharmOpen}
                  data-testid="reharmonize-button"
                  onClick={() => {
                    // One panel at a time: Reharmonize takes the place of Play the changes, and gives way to it.
                    setReharmOpen(!reharmOpen);
                    setChangesOpen(false);
                  }}
                />
              </div>
            </>
          ) : (
            <p className="ch-note" data-testid="play-no-chords">
              {chordsCopy('chords.play.noChords')}{' '}
              <Link to={`/charts/${encodeURIComponent(id)}`}>{chordsCopy('chords.play.noChordsLink')}</Link>
            </p>
          )}
          {banners}
          <p className="ui-visually-hidden" role="status" aria-live="polite">
            {announce}
          </p>
          {reharmOpen ? (
            <Reharmonize
              doc={doc}
              rows={ownRows}
              instrument={instrument}
              sound={progression}
              update={update}
              newId={svc.newId}
              onHear={() => player.stop()}
              onAnnounce={setAnnounce}
              onClose={() => setReharmOpen(false)}
            />
          ) : null}
          {changesOpen && canDrill && svc.startChanges ? (
            <PlayChanges rows={rows} instrument={instrument} style={doc.style} tempoMarking={doc.tempo} chartId={doc.id} chartTitle={printTitle} onStart={svc.startChanges.bind(svc)} onClose={() => setChangesOpen(false)} />
          ) : null}
          <PlaybackBar player={player} state={playState} rows={rows} progression={progression} progressionState={progressionState} />
        </div>
      </VideoProvider>
    );
  }

  return (
    <VideoProvider services={svc.videos} player={player}>
    <div className="ch" data-testid="screen-chords-chart" data-view={shown} data-mode="charts">
      <div className="ch-bar">
        <Link to="/charts" className="ch-back">
          <Glyph id="chevron-left" size={22} />
          <span>{chordsCopy('chords.chart.back')}</span>
        </Link>
      </div>
      <header className="ch-head">
        <label className="ui-visually-hidden" htmlFor="ch-title">
          {chordsCopy('chords.chart.titleLabel')}
        </label>
        <input id="ch-title" className="ch-title-input" type="text" value={doc.title} placeholder={chordsCopy('chords.chart.untitled')} onChange={(e) => update((d, now) => setTitle(d, e.target.value, now))} />
        <h1 className="ch-print-title">{shown === 'tones' ? chordsCopy('chords.tones.printTitle', { title: printTitle, instrument: instrument.label }) : chordsCopy('chords.print.title', { title: printTitle })}</h1>
      </header>

      <div className="ch-controls">
        <div className="ch-control">
          <span className="ch-control-label">{chordsCopy('chords.chart.view')}</span>
          <SegmentedControl<View>
            ariaLabel={chordsCopy('chords.chart.view')}
            value={view}
            onChange={setView}
            options={[
              { value: 'tones', label: chordsCopy('chords.chart.view.tones') },
              ...(guitar ? [{ value: 'chart' as const, label: chordsCopy('chords.chart.view.chart') }] : []),
              { value: 'page', label: chordsCopy('chords.chart.view.page') },
            ]}
          />
        </div>
        {guitar && view !== 'tones' ? (
        <div className="ch-control">
          <span className="ch-control-label">{chordsCopy('chords.chart.profile')}</span>
          <SegmentedControl<ChartProfile>
            ariaLabel={chordsCopy('chords.chart.profile')}
            value={doc.profile}
            onChange={(p) => update((d, now) => setProfile(d, p, now))}
            options={PROFILES.map((p) => ({ value: p, label: chordsCopy(`chords.chart.profile.${p}`), tooltip: chordsCopy(`chords.chart.profile.${p}.hint`) }))}
          />
        </div>
        ) : null}
        <Button label={chordsCopy('chords.chart.print')} variant="secondary" icon="download" onClick={onPrint} />
        {hasPlayable ? (
          <Link to={`/play/${encodeURIComponent(id)}`} className="ch-play-over ui-button ui-button-primary ui-button-default" data-testid="play-over-chart">
            {chordsCopy('chords.chart.playOver')}
          </Link>
        ) : null}
        {versionSwitch}
      </div>
      {hasVersion && view === 'page' && doc.version === 'reharm' ? (
        <p className="ch-note" data-testid="version-page-note">
          {chordsCopy('chords.reharm.version.page')}
        </p>
      ) : null}

      {banners}

      <p className="ui-visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>

      {pageShown ? (
        <div className="ch-layout" data-has-page={imageUrl ? 'true' : undefined}>
          {imageUrl ? (
            <section className="ch-pagepane" aria-labelledby="ch-page-h">
              <div className="ch-listhead">
                <h2 id="ch-page-h" className="ch-h2">
                  {chordsCopy('chords.page.heading')}
                </h2>
                <Button
                  label={adding ? chordsCopy('chords.page.addBoxCancel') : chordsCopy('chords.page.addBox')}
                  variant={adding ? 'primary' : 'secondary'}
                  size="compact"
                  aria-pressed={adding}
                  onClick={() => setAdding(!adding)}
                />
              </div>
              <SegmentedControl
                ariaLabel={chordsCopy('chords.page.zoom')}
                value={zoom}
                onChange={setZoom}
                options={[
                  { value: '1', label: chordsCopy('chords.page.zoom.fit') },
                  { value: '2', label: chordsCopy('chords.page.zoom.2') },
                  { value: '3', label: chordsCopy('chords.page.zoom.3') },
                ]}
              />
              {adding ? (
                <p className="ch-note" role="status">
                  {chordsCopy('chords.page.addBoxOn')}
                </p>
              ) : null}
              <PageView
                doc={doc}
                rows={rows}
                imageUrl={imageUrl}
                activeId={activeId}
                soundingId={playState.key}
                adding={adding}
                zoom={Number(zoom)}
                onSelect={setActiveId}
                onOpen={(cid) => setEditing({ kind: 'chord', id: cid })}
                onAddAt={(x, y) => {
                  const p = placeOnPage(doc, x, y);
                  startNew(p.at, p.systemIndex, p.barIndex, p.box);
                }}
              />
            </section>
          ) : null}
          {list}
        </div>
      ) : shown === 'tones' ? (
        <ChordTonesView rows={rows} instrument={instrument} style={doc.style} soundingKey={playState.key} playAll={playItems.length > 0 ? <PlayAllButton player={player} state={playState} items={playItems} /> : null} />
      ) : (
        <>
          <div className="ch-listhead ch-chordbar">
            <h2 className="ch-h2">{chordsCopy('chords.list.chords')}</h2>
            {playItems.length > 0 ? <PlayAllButton player={player} state={playState} items={playItems} /> : null}
          </div>
          <ChartGrid rows={rows} player={player} playState={playState} />
        </>
      )}

      <PlaybackBar player={player} state={playState} rows={rows} progression={progression} progressionState={progressionState} />

      {editing ? (
        <ChordEditor
          row={editingRow ?? null}
          number={editingRow ? editingRow.number : editing.kind === 'new' ? editing.at + 1 : 0}
          style={doc.style}
          onApply={applyEditor}
          onDelete={() => editingRow && onDelete(editingRow)}
          onCancel={() => setEditing(null)}
        />
      ) : null}
    </div>
    </VideoProvider>
  );
}
