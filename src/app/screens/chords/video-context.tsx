/**
 * The clip state of a chart screen (PLAN R87): which shape's video is open (one at a time), the player's decisions about
 * clips, and whether they have read the notice. Nothing here touches the video site; the panel does, after a press.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { findShapePattern, type ParsedChord, type Voicing } from '../../../guitar/index.ts';
import { createChordVideoStore, emptyOverrides, type ChordVideoOverrides } from '../../../store/chord-videos.ts';
import { KV_CHORD_VIDEO_NOTICE } from '../../../store/keys.ts';
import type { ChordPlayer } from './chord-player.ts';
import type { ChordVideoServices } from './services.ts';
import { clipsFor, shippedPatterns, type Clip, type ShippedPattern } from './videos.ts';

export interface VideoApi {
  /** The key of the shape whose clip is open (a chord's own shape is its chord id, an alternative `chord id#shape id`), or null. */
  openKey: string | null;
  /** The shape's pattern when it has at least one clip to offer, else null. */
  patternFor(voicing: Voicing, parsed: ParsedChord | null): ShippedPattern | null;
  clipsFor(pattern: ShippedPattern): Clip[];
  /** Opens the clip of this shape: stops any strum and any other clip. */
  open(key: string, opener: HTMLElement | null): void;
  /** Closes the open clip; its frame is removed. Focus goes back to the button that opened it unless `restoreFocus` is false. */
  close(restoreFocus?: boolean): void;
  /** Applies an edit to the player's decisions about this shape and stores it. */
  edit(patternId: string, change: (o: ChordVideoOverrides) => ChordVideoOverrides): void;
  /** True when the player has read the notice on this device. */
  acknowledged: boolean;
  acknowledge(): void;
  saveFailed: boolean;
  /** A short line for screen readers (the panel's own text is read where it sits). */
  announce(text: string): void;
  player: ChordPlayer;
  services: ChordVideoServices;
  online(): boolean;
  webOrigin(): boolean;
  pageOrigin(): string | null;
}

const VideoContext = createContext<VideoApi | null>(null);

export function useVideos(): VideoApi {
  const v = useContext(VideoContext);
  if (!v) throw new Error('The video buttons need a VideoProvider');
  return v;
}

/** The api when there is one (a play button outside the provider still works). */
export function useVideosOptional(): VideoApi | null {
  return useContext(VideoContext);
}

const isOnlineNow = (): boolean => (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine);
const originNow = (): string | null => (typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : null);

export function VideoProvider({ services, player, children }: { services: ChordVideoServices; player: ChordPlayer; children: ReactNode }) {
  const store = useMemo(() => createChordVideoStore(services.kv), [services.kv]);
  const patterns = services.patterns ?? shippedPatterns;
  const [overrides, setOverrides] = useState<Readonly<Record<string, ChordVideoOverrides>>>({});
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const [acknowledged, setAcknowledged] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const opener = useRef<HTMLElement | null>(null);

  // The player's decisions and the notice are read once, from the device. Nothing is sent anywhere.
  useEffect(() => {
    let live = true;
    store.all().then(
      (all) => live && setOverrides((cur) => ({ ...all, ...cur })),
      () => undefined,
    );
    services.kv.get(KV_CHORD_VIDEO_NOTICE).then(
      (v) => live && setAcknowledged(v === true),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [store, services.kv]);

  const withVideos = useMemo(() => patterns.filter((p) => p.videos.length > 0), [patterns]);

  const patternFor = useCallback(
    (voicing: Voicing, parsed: ParsedChord | null): ShippedPattern | null => {
      const p = findShapePattern(withVideos, voicing, parsed);
      return p && clipsFor(p, overrides[p.patternId]).length > 0 ? p : null;
    },
    [withVideos, overrides],
  );

  const close = useCallback((restoreFocus = true) => {
    setOpenKey(null);
    const el = opener.current;
    opener.current = null;
    if (restoreFocus && el && el.isConnected) el.focus();
  }, []);

  const open = useCallback(
    (key: string, from: HTMLElement | null) => {
      player.stop();
      opener.current = from;
      setOpenKey(key);
    },
    [player],
  );

  const edit = useCallback(
    (patternId: string, change: (o: ChordVideoOverrides) => ChordVideoOverrides) => {
      const next = change(overridesRef.current[patternId] ?? emptyOverrides(patternId));
      overridesRef.current = { ...overridesRef.current, [patternId]: next };
      setOverrides(overridesRef.current);
      store.save(next).then(
        () => setSaveFailed(false),
        () => setSaveFailed(true),
      );
    },
    [store],
  );

  const acknowledge = useCallback(() => {
    setAcknowledged(true);
    services.kv.set(KV_CHORD_VIDEO_NOTICE, true).catch(() => undefined);
  }, [services.kv]);

  const value = useMemo<VideoApi>(
    () => ({
      openKey,
      patternFor,
      clipsFor: (pattern) => clipsFor(pattern, overrides[pattern.patternId]),
      open,
      close,
      edit,
      acknowledged,
      acknowledge,
      saveFailed,
      announce: setSaid,
      player,
      services,
      online: () => (services.online ? services.online() : isOnlineNow()),
      webOrigin: () => (services.pageOrigin ? services.pageOrigin() : originNow()) !== null,
      pageOrigin: () => (services.pageOrigin ? services.pageOrigin() : originNow()),
    }),
    [openKey, patternFor, overrides, open, close, edit, acknowledged, acknowledge, saveFailed, player, services],
  );

  return (
    <VideoContext.Provider value={value}>
      {children}
      <p className="ui-visually-hidden" role="status" aria-live="polite" data-testid="clip-status">
        {said}
      </p>
    </VideoContext.Provider>
  );
}
