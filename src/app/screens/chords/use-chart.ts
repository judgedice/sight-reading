import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChartDoc } from '../../../store/charts.ts';
import { useChordsServices } from './services.ts';

export type ChartState = { status: 'loading' } | { status: 'missing' } | { status: 'ready'; doc: ChartDoc };

export interface UseChart {
  state: ChartState;
  /** The page picture as an object URL, or null while loading or when this device has none. */
  imageUrl: string | null;
  /** Applies a change and saves it. Saves run in order. */
  update(change: (doc: ChartDoc, now: string) => ChartDoc): void;
  /** True when the last save did not go through. */
  saveFailed: boolean;
}

/** Loads one chart and its picture, and saves every change. */
export function useChart(id: string): UseChart {
  const svc = useChordsServices();
  const [state, setState] = useState<ChartState>({ status: 'loading' });
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const docRef = useRef<ChartDoc | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    docRef.current = null;
    setState({ status: 'loading' });
    setImageUrl(null);
    void (async () => {
      const doc = await svc.charts.get(id).catch(() => undefined);
      if (cancelled) return;
      if (!doc) {
        setState({ status: 'missing' });
        return;
      }
      docRef.current = doc;
      setState({ status: 'ready', doc });
      if (doc.page?.hasImage) {
        const blob = await svc.charts.image(id).catch(() => undefined);
        if (cancelled || !blob) return;
        url = URL.createObjectURL(blob as Blob);
        setImageUrl(url);
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, svc]);

  const update = useCallback(
    (change: (doc: ChartDoc, now: string) => ChartDoc) => {
      const cur = docRef.current;
      if (!cur) return;
      const next = change(cur, svc.now());
      if (next === cur) return;
      docRef.current = next;
      setState({ status: 'ready', doc: next });
      chain.current = chain.current
        .then(() => svc.charts.save(next))
        .then(() => setSaveFailed(false))
        .catch(() => setSaveFailed(true));
    },
    [svc],
  );

  return { state, imageUrl, update, saveFailed };
}
