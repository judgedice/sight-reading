/** Settings > Data (04 section 5.11): export, import, delete all, storage used, offline music. */
import { useEffect, useRef, useState } from 'react';
import { copy } from '../../../ui/copy/copy.ts';
import { Banner, Card } from '../../../ui/components/containers/index.ts';
import { Button, Toggle } from '../../../ui/components/form/index.ts';
import { Modal, useToast } from '../../../ui/primitives/index.ts';
import { deleteAllData, downloadText, exportBackupText, importBackupText, importErrorText, backupFileName } from './data-io.ts';
import { DELETE_WORD, sizeParts } from './model.ts';
import { Group, Row, Section } from './Section.tsx';
import { text } from './text.ts';
import { useSettingsServices } from './context.ts';

type Pending = { kind: 'import'; raw: string } | { kind: 'delete' } | { kind: 'recordings' } | null;

export function DataSection() {
  const s = useSettingsServices();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bytes, setBytes] = useState<number | null | undefined>(undefined);
  const [recCount, setRecCount] = useState<number | null>(null);
  const [offlineBusy, setOfflineBusy] = useState(false);
  // The device-local opt-in to keep microphone audio in diagnostics (PLAN R64). null until read.
  const [keepSound, setKeepSound] = useState<boolean | null>(null);
  const diag = s.diagnostics;

  useEffect(() => {
    let live = true;
    s.storageUsed?.().then(
      (n) => live && setBytes(n),
      () => live && setBytes(null),
    );
    return () => {
      live = false;
    };
  }, [s]);

  const recs = s.recordings;
  const loadRecCount = (): void => {
    recs?.count().then(setRecCount, () => setRecCount(null));
  };
  useEffect(() => {
    if (!recs) return;
    let live = true;
    recs.count().then(
      (n) => live && setRecCount(n),
      () => live && setRecCount(null),
    );
    return () => {
      live = false;
    };
  }, [recs]);

  useEffect(() => {
    if (!diag) return;
    let live = true;
    diag.settings().then(
      (v) => live && setKeepSound(v.includeAudio),
      () => live && setKeepSound(false),
    );
    return () => {
      live = false;
    };
  }, [diag]);

  const exportRecent = async (): Promise<void> => {
    if (!diag) return;
    setError(null);
    try {
      const file = await diag.exportRecent();
      // No stored try yet: there is no file to save.
      if (!file) return;
      const outcome = await (diag.download ?? downloadText)(file.fileName, file.text);
      if (outcome !== 'cancelled') toast.show({ text: copy('diagnostics.saved', { file: file.fileName }) });
    } catch {
      setError(text('settings.data.exportFailed'));
    }
  };

  const setKeep = async (on: boolean): Promise<void> => {
    if (!diag) return;
    setKeepSound(on);
    try {
      await diag.setSettings({ includeAudio: on });
    } catch {
      setKeepSound(!on);
      setError(text('settings.data.exportFailed'));
    }
  };

  const closePending = (): void => {
    setPending(null);
    setTyped('');
  };

  const exportData = async (): Promise<void> => {
    setError(null);
    try {
      const body = await exportBackupText(s.repos, s.kv);
      const outcome = await downloadText(backupFileName(s.localDay()), body);
      if (outcome !== 'cancelled') toast.show({ text: copy('toast.saved') });
    } catch {
      setError(text('settings.data.exportFailed'));
    }
  };

  const chooseFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setError(null);
    setPending({ kind: 'import', raw: await file.text() });
  };

  const confirmImport = async (raw: string): Promise<void> => {
    closePending();
    try {
      await importBackupText(s.repos, s.kv, raw);
      await s.onDataReplaced();
      toast.show({ text: copy('toast.saved') });
    } catch (e) {
      setError(importErrorText(e));
    }
  };

  const confirmDelete = async (): Promise<void> => {
    closePending();
    try {
      await deleteAllData(s.repos, s.kv);
      await s.onDataReplaced();
      toast.show({ text: text('settings.data.deleted') });
    } catch {
      setError(text('settings.data.deleteFailed'));
    }
  };

  const confirmDeleteRecordings = async (): Promise<void> => {
    closePending();
    try {
      await recs?.clear();
      toast.show({ text: text('settings.data.recordings.deleted') });
    } catch {
      setError(text('settings.data.recordings.deleteFailed'));
    }
    loadRecCount();
  };

  const downloadMusic = async (): Promise<void> => {
    if (!s.downloadMusic) return;
    setOfflineBusy(true);
    setError(null);
    try {
      await s.downloadMusic();
      toast.show({ text: copy('toast.saved') });
    } catch {
      setError(text('settings.data.offlineFailed'));
    } finally {
      setOfflineBusy(false);
    }
  };

  const sizeLabel =
    bytes === undefined || bytes === null ? null : (() => {
      const p = sizeParts(bytes);
      return text(p.unit === 'mb' ? 'settings.data.size.mb' : 'settings.data.size.kb', { n: p.n });
    })();

  return (
    <Section id="data" title={copy('settings.section.data')}>
      {error ? <Banner tone="danger" text={error} /> : null}
      {diag ? (
        <>
          <p className="set-hint set-lead">{copy('settings.data.diagnostics.lead')}</p>
          <Group>
            <Row label={copy('settings.data.exportDiagnostics')} inline>
              <Button label={copy('action.exportDiagnostics')} variant="secondary" icon="download" onClick={() => void exportRecent()} />
            </Row>
            {diag.soundOptInShown && keepSound !== null ? (
              <Row label={copy('diagnostics.keepSound')} hint={copy('diagnostics.keepSound.hint')} inline>
                <Toggle label={copy('diagnostics.keepSound')} checked={keepSound} onChange={(v) => void setKeep(v)} />
              </Row>
            ) : null}
          </Group>
        </>
      ) : null}
      <Group>
      <Row label={copy('settings.data.export')} hint={copy('settings.data.exportCharts')} inline>
        <Button label={copy('settings.data.export')} variant="secondary" icon="download" onClick={() => void exportData()} />
      </Row>

      <Row label={copy('settings.data.import')} inline>
        <div className="set-actions">
          <Button label={copy('action.importBackup')} variant="secondary" icon="upload" onClick={() => fileInput.current?.click()} />
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="ui-visually-hidden"
            aria-label={copy('action.importBackup')}
            data-testid="import-file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void chooseFile(file);
            }}
          />
        </div>
      </Row>

      {sizeLabel !== null ? (
        <Row label={copy('settings.data.storageUsed')} inline>
          <span>{sizeLabel}</span>
        </Row>
      ) : null}

      {recs && recCount !== null ? (
        <Row label={text('settings.data.recordings')} hint={text('settings.data.recordings.hint')} inline>
          <div className="set-actions">
            <span>{text('settings.data.recordings.count', { n: recCount })}</span>
            <Button
              label={text('settings.data.recordings.delete')}
              variant="danger"
              icon="trash"
              disabled={recCount === 0}
              onClick={() => setPending({ kind: 'recordings' })}
            />
          </div>
        </Row>
      ) : null}

      {s.downloadMusic ? (
        <Row label={text('settings.data.offline')} inline>
          <Button label={copy('action.downloadMusic')} variant="secondary" loading={offlineBusy} onClick={() => void downloadMusic()} />
        </Row>
      ) : null}

      <Row label={copy('settings.data.delete')} inline>
        <Button label={copy('settings.data.delete')} variant="danger" icon="trash" onClick={() => setPending({ kind: 'delete' })} />
      </Row>
      </Group>

      <Modal
        open={pending?.kind === 'import'}
        title={text('settings.data.importTitle')}
        onClose={closePending}
      >
        <Card>
          <p>{text('settings.data.importBody')}</p>
          <p>{copy('settings.data.importCharts')}</p>
          <div className="set-actions">
            <Button label={text('action.cancel')} variant="secondary" onClick={closePending} />
            <Button
              label={copy('action.importBackup')}
              variant="primary"
              onClick={() => {
                if (pending?.kind === 'import') void confirmImport(pending.raw);
              }}
            />
          </div>
        </Card>
      </Modal>

      <Modal open={pending?.kind === 'recordings'} title={text('settings.data.recordings.deleteTitle')} onClose={closePending}>
        <Card>
          <p>{text('settings.data.recordings.deleteBody')}</p>
          <div className="set-actions">
            <Button label={text('action.cancel')} variant="secondary" onClick={closePending} />
            <Button label={text('settings.data.recordings.delete')} variant="danger" onClick={() => void confirmDeleteRecordings()} />
          </div>
        </Card>
      </Modal>

      <Modal open={pending?.kind === 'delete'} title={text('settings.data.deleteTitle')} onClose={closePending}>
        <Card>
          <p>{text('settings.data.deleteBody')}</p>
          <p>{copy('settings.data.deleteCharts')}</p>
          <label htmlFor="set-delete-confirm" className="set-label">
            {text('settings.data.deleteHint')}
          </label>
          <input
            id="set-delete-confirm"
            className="set-text"
            type="text"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <div className="set-actions">
            <Button label={text('action.cancel')} variant="secondary" onClick={closePending} />
            <Button
              label={text('settings.data.deleteConfirm')}
              variant="danger"
              disabled={typed !== DELETE_WORD}
              onClick={() => void confirmDelete()}
            />
          </div>
        </Card>
      </Modal>
    </Section>
  );
}
