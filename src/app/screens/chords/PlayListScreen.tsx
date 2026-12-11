import { useEffect, useState } from 'react';
import type { ChartDoc } from '../../../store/charts.ts';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { Card } from '../../../ui/components/containers/Card.tsx';
import { Link } from '../../router.tsx';
import { useChordsServices } from './services.ts';

/** `#/play`: the player's charts to play over. A player with no chart is sent to Charts to add one. */
export function PlayListScreen() {
  const svc = useChordsServices();
  const [charts, setCharts] = useState<ChartDoc[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    svc.charts.list().then(
      (list) => live && setCharts(list),
      () => {
        if (!live) return;
        setCharts([]);
        setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [svc]);

  return (
    <div className="ch" data-testid="screen-play">
      <header className="ch-head">
        <h1 className="ch-h1">{chordsCopy('chords.play.title')}</h1>
        <p className="ch-lead">{chordsCopy('chords.play.intro')}</p>
      </header>
      {failed ? (
        <p className="ch-error" role="alert">
          {chordsCopy('chords.list.loadFailed')}
        </p>
      ) : null}
      {charts && charts.length === 0 && !failed ? (
        <section className="ch-section ch-empty" data-testid="play-empty" aria-labelledby="ch-play-empty">
          <h2 id="ch-play-empty" className="ch-h2">
            {chordsCopy('chords.play.empty.title')}
          </h2>
          <p className="ch-note">{chordsCopy('chords.play.empty.body')}</p>
          <Link to="/charts" className="ch-play-empty-link ui-button ui-button-primary ui-button-default">
            {chordsCopy('chords.play.empty.action')}
          </Link>
        </section>
      ) : null}
      {charts && charts.length > 0 ? (
        <section className="ch-section" aria-labelledby="ch-play-list">
          <h2 id="ch-play-list" className="ch-h2">
            {chordsCopy('chords.play.list')}
          </h2>
          <ul className="ch-saved" data-testid="play-charts">
            {charts.map((c) => (
              <li key={c.id}>
                <Card className="ch-saved-card">
                  <div className="ch-saved-main">
                    <Link to={`/play/${encodeURIComponent(c.id)}`} className="ch-saved-link">
                      {c.title}
                    </Link>
                    <span className="ch-meta">{chordsCopy('chords.list.count', { n: c.chords.length })}</span>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
