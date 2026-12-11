import { useEffect, useRef, useState, type DragEvent } from 'react';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { Select } from '../../../ui/components/form/Select.tsx';
import { Card } from '../../../ui/components/containers/Card.tsx';
import { useNavigate } from '../../router.tsx';
import { applyReading, defaultTitle, emptyChart } from './model.ts';
import { ReaderError, ReadStopped, type PickedPage, type ReadStage, type ReaderPort } from './reader.ts';
import { useChordsServices } from './services.ts';
import type { ChartDoc } from '../../../store/charts.ts';

type Phase =
  | { kind: 'idle' }
  | { kind: 'opening' }
  | { kind: 'pick'; file: File; pages: PickedPage[]; index: number }
  | { kind: 'reading'; page: PickedPage; stage: ReadStage; fraction: number };

const ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';

function errorText(e: unknown): string {
  if (e instanceof ReaderError) {
    if (e.code === 'unsupported') return chordsCopy('chords.add.error.unsupported');
    if (e.code === 'decode') return chordsCopy('chords.add.error.decode');
    if (e.code === 'pdf') return chordsCopy('chords.add.error.pdf');
  }
  return chordsCopy('chords.add.error.other');
}

function readBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error ?? new Error('The file could not be read.'));
    r.readAsArrayBuffer(file);
  });
}

/**
 * The picked or dropped file as bytes this page owns. The read starts in the same turn as the event that handed the
 * file over: a file from the system's picker or from a drop is only promised readable while the input still holds it
 * and the event is being handled. The first page ever added also waits for the reader's code to load, and by then the
 * input had been cleared and (in the desktop shell's web view) the file could no longer be read, so the first
 * "Choose a file" failed and the second worked.
 */
export function ownedCopy(file: File): Promise<File> {
  const bytes = readBytes(file);
  return bytes.then((b) => new File([b], file.name, { type: file.type, lastModified: file.lastModified }));
}

/** Object URL of a blob for as long as the component shows it. */
function useBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** "Add a page": the file picker, the drop target, "Type the chords instead", and the reading step with its progress and Cancel. */
export function AddPanel() {
  const svc = useChordsServices();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reader = useRef<ReaderPort | null>(null);
  const abort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const pageBlob = phase.kind === 'reading' ? phase.page.image : phase.kind === 'pick' ? (phase.pages[phase.index]?.image ?? null) : null;
  const pageUrl = useBlobUrl(pageBlob);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
      reader.current?.dispose();
    };
  }, []);

  const save = async (doc: ChartDoc, image?: Blob): Promise<void> => {
    try {
      await svc.charts.save(doc, image);
    } catch {
      if (alive.current) {
        setError(chordsCopy('chords.add.error.save'));
        setPhase({ kind: 'idle' });
      }
      return;
    }
    navigate(`/charts/${encodeURIComponent(doc.id)}`);
  };

  const readPage = async (file: File, page: PickedPage): Promise<void> => {
    const port = reader.current;
    if (!port) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setPhase({ kind: 'reading', page, stage: 'prepare', fraction: 0 });
    const base: ChartDoc = {
      ...emptyChart({ id: svc.newId(), title: defaultTitle(file.name, chordsCopy('chords.chart.untitled')), now: svc.now() }),
      page: { width: page.width, height: page.height, hasImage: true },
    };
    let doc: ChartDoc;
    try {
      const result = await port.read(page, { signal: ctl.signal, onProgress: (stage, fraction) => alive.current && setPhase({ kind: 'reading', page, stage, fraction }) });
      doc = applyReading(base, result);
    } catch (e) {
      // The page still opens, with nothing read: the player types the chords in order.
      doc = { ...base, reading: e instanceof ReadStopped ? 'cancelled' : 'failed' };
    }
    if (alive.current) await save(doc, page.image);
  };

  const open = async (picked: Promise<File>): Promise<void> => {
    setError(null);
    setPhase({ kind: 'opening' });
    try {
      // The reader's code loads while the file is read; neither waits for the other.
      const loading = reader.current ? Promise.resolve(reader.current) : svc.loadReader();
      loading.catch(() => undefined);
      const file = await picked;
      reader.current ??= await loading;
      const pages = await reader.current.open(file);
      if (!alive.current) return;
      const first = pages[0];
      if (!first) {
        setError(chordsCopy('chords.add.error.other'));
        setPhase({ kind: 'idle' });
      } else if (pages.length > 1) {
        setPhase({ kind: 'pick', file, pages, index: 0 });
      } else {
        await readPage(file, first);
      }
    } catch (e) {
      if (!alive.current) return;
      setError(errorText(e));
      setPhase({ kind: 'idle' });
    }
  };

  const typeInstead = async (): Promise<void> => {
    const doc = emptyChart({ id: svc.newId(), title: chordsCopy('chords.chart.untitled'), now: svc.now() });
    await save(doc);
  };

  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && phase.kind === 'idle') void open(ownedCopy(file));
  };

  if (phase.kind === 'reading') {
    const percent = Math.round(phase.fraction * 100);
    const stage = chordsCopy(`chords.read.stage.${phase.stage}`);
    return (
      <Card className="ch-card">
        <h2 className="ch-h2">{chordsCopy('chords.read.title')}</h2>
        <p className="ch-note">{chordsCopy('chords.read.guess')}</p>
        <div className="ch-reading">
          {pageUrl ? <img className="ch-reading-page" src={pageUrl} alt="" /> : null}
          <div className="ch-reading-side">
            <label className="ch-progress-label" htmlFor="ch-progress">
              {chordsCopy('chords.read.progress', { stage, percent })}
            </label>
            <progress id="ch-progress" className="ch-progress" max={100} value={percent} />
            <p className="ui-visually-hidden" role="status">
              {stage}
            </p>
            <Button label={chordsCopy('chords.read.cancel')} variant="secondary" onClick={() => abort.current?.abort()} />
          </div>
        </div>
      </Card>
    );
  }

  if (phase.kind === 'pick') {
    const options = phase.pages.map((p) => ({ value: String(p.index), label: chordsCopy('chords.add.pageOption', { n: p.index + 1 }) }));
    return (
      <Card className="ch-card">
        <h2 className="ch-h2">{chordsCopy('chords.add.heading')}</h2>
        <p className="ch-note">{chordsCopy('chords.add.pageCount', { n: phase.pages.length })}</p>
        <div className="ch-reading">
          {pageUrl ? <img className="ch-reading-page" src={pageUrl} alt="" /> : null}
          <div className="ch-reading-side">
            <Select
              ariaLabel={chordsCopy('chords.add.pageLabel')}
              options={options}
              value={String(phase.index)}
              onChange={(v) => setPhase({ ...phase, index: Number(v) })}
            />
            <Button label={chordsCopy('chords.add.read')} variant="primary" onClick={() => void readPage(phase.file, phase.pages[phase.index]!)} />
          </div>
        </div>
      </Card>
    );
  }

  const busy = phase.kind === 'opening';
  return (
    <Card className="ch-card">
      <div
        className="ch-drop"
        data-dragging={dragging ? 'true' : undefined}
        data-testid="chords-drop"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <h2 className="ch-h2">{chordsCopy('chords.add.heading')}</h2>
        <p className="ch-note">{dragging ? chordsCopy('chords.add.dropNow') : `${chordsCopy('chords.add.accepts')} ${chordsCopy('chords.add.drop')}`}</p>
        <div className="ch-actions">
          <input
            ref={input}
            className="ui-visually-hidden"
            type="file"
            accept={ACCEPT}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="chords-file"
            onChange={(e) => {
              const el = e.target;
              const file = el.files?.[0];
              if (!file) return;
              // The input is cleared (so the same file can be chosen again) only once its bytes are ours.
              const copy = ownedCopy(file);
              void copy.then(
                () => (el.value = ''),
                () => (el.value = ''),
              );
              void open(copy);
            }}
          />
          <Button label={chordsCopy('chords.add.choose')} variant="primary" loading={busy} onClick={() => input.current?.click()} />
          <Button label={chordsCopy('chords.add.type')} variant="secondary" onClick={() => void typeInstead()} />
        </div>
        <p className="ch-privacy" data-testid="chords-privacy">
          {chordsCopy('chords.add.privacy')}
        </p>
        {busy ? (
          <p className="ch-note" role="status">
            {chordsCopy('chords.add.opening')}
          </p>
        ) : null}
        {error ? (
          <p className="ch-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
