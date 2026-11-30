import { useCallback, useEffect, useState } from 'react';
import type { ChartDoc } from '../../../store/charts.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { Card } from '../../../ui/components/containers/Card.tsx';
import { Modal } from '../../../ui/primitives/index.ts';
import { Link } from '../../router.tsx';
import { AddPanel } from './AddPanel.tsx';
import { useChordsServices } from './services.ts';

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** `#/chords`: the saved charts and "Add a page". */
export function ListScreen() {
  const svc = useChordsServices();
  const [charts, setCharts] = useState<ChartDoc[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [deleting, setDeleting] = useState<ChartDoc | null>(null);

  const load = useCallback(() => {
    svc.charts.list().then(
      (list) => setCharts(list),
      () => {
        setCharts([]);
        setFailed(true);
      },
    );
  }, [svc]);
  useEffect(load, [load]);

  const confirmDelete = async (): Promise<void> => {
    const doc = deleting;
    setDeleting(null);
    if (!doc) return;
    await svc.charts.remove(doc.id).catch(() => undefined);
    load();
  };

  return (
    <div className="ch" data-testid="screen-chords">
      <header className="ch-head">
        <h1 className="ch-h1">{chordsCopy('chords.title')}</h1>
        <p className="ch-lead">{chordsCopy('chords.intro')}</p>
      </header>
      <AddPanel />
      <section className="ch-section" aria-labelledby="ch-saved">
        <h2 id="ch-saved" className="ch-h2">
          {chordsCopy('chords.list.heading')}
        </h2>
        {failed ? (
          <p className="ch-error" role="alert">
            {chordsCopy('chords.list.loadFailed')}
          </p>
        ) : null}
        {charts && charts.length === 0 && !failed ? <p className="ch-note">{chordsCopy('chords.list.empty')}</p> : null}
        {charts && charts.length > 0 ? (
          <ul className="ch-saved" data-testid="chords-saved">
            {charts.map((c) => (
              <li key={c.id}>
                <Card className="ch-saved-card">
                  <div className="ch-saved-main">
                    <Link to={`/chords/${encodeURIComponent(c.id)}`} className="ch-saved-link">
                      {c.title}
                    </Link>
                    <span className="ch-meta">
                      {chordsCopy('chords.list.count', { n: c.chords.length })}
                      {' · '}
                      {chordsCopy('chords.list.created', { date: formatDate(c.createdAt) })}
                    </span>
                  </div>
                  <Button label={chordsCopy('chords.list.delete')} aria-label={chordsCopy('chords.list.deleteLabel', { title: c.title })} variant="quiet" size="compact" icon="trash" onClick={() => setDeleting(c)} />
                </Card>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <Modal
        open={deleting !== null}
        title={chordsCopy('chords.list.deleteTitle')}
        size="confirm"
        onClose={() => setDeleting(null)}
        footer={
          <>
            <Button label={chordsCopy('chords.editor.cancel')} variant="secondary" onClick={() => setDeleting(null)} />
            <Button label={chordsCopy('chords.list.deleteConfirm')} variant="danger" onClick={() => void confirmDelete()} />
          </>
        }
      >
        <p>{chordsCopy('chords.list.deleteBody', { title: deleting?.title ?? '' })}</p>
      </Modal>
    </div>
  );
}
