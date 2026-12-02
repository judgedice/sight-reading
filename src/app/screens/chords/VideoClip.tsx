/**
 * The video button and the player panel of a shape (PLAN R87). Nothing of the video site loads until the player presses a
 * video button and, the first time, the notice's button. The panel embeds only the site's own player (no-cookie host), in a
 * sandboxed frame, and removes the frame when it closes. Offline, or when the player does not speak within a few seconds,
 * or reports an error, the sampled strum plays instead and one quiet line says so.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { toChordDiagram, type ParsedChord, type Voicing } from '../../../guitar/index.ts';
import { Button } from '../../../ui/components/form/Button.tsx';
import { chordsCopy } from '../../../ui/copy/chords.ts';
import { hideVideo, markRight, setOwnVideo, setStartOf } from '../../../store/chord-videos.ts';
import { ChordBox } from './ChordBox.tsx';
import type { Lit } from './PlayButton.tsx';
import { useVideos, type VideoApi } from './video-context.tsx';
import { timeText, type Clip, type ClipLabel } from './videos.ts';
import { EMBED_ORIGIN, embedUrl, LISTENING_MESSAGE, loopbackPlayerUrl, parseVideoLink, readPlayerMessage, watchUrl, type ClipWindow } from './youtube.ts';

// ---- the button ------------------------------------------------------------------------------------------------------

export interface VideoButtonProps {
  itemKey: string;
  voicing: Voicing;
  parsed: ParsedChord | null;
  /** The accessible name: "Watch chord 3, C minor 7, on video". It stays the same while the panel is open; `aria-expanded` says so. */
  label: string;
}

/** A small button beside Play, only for a shape that has at least one clip to offer. */
export function VideoButton({ itemKey, voicing, parsed, label }: VideoButtonProps) {
  const api = useVideos();
  const pattern = api.patternFor(voicing, parsed);
  // An open panel keeps its button, so the player can close it from where they opened it.
  if (!pattern && api.openKey !== itemKey) return null;
  const open = api.openKey === itemKey;
  return (
    <button
      type="button"
      className="ui-button ui-button-secondary ui-button-compact ch-video"
      data-testid="chord-video"
      aria-label={label}
      title={label}
      aria-expanded={open}
      onClick={(e) => (open ? api.close() : api.open(itemKey, e.currentTarget))}
    >
      <span aria-hidden="true">{chordsCopy('chords.video.button')}</span>
    </button>
  );
}

// ---- the panel -------------------------------------------------------------------------------------------------------

type Phase = 'notice' | 'loading' | 'ready' | 'failed';
type Why = 'offline' | 'timeout' | 'error' | 'blocked';
interface Launch {
  n: number;
  videoId: string;
  /** The frame's address; null while the shell is still asked for its player page's address. */
  src: string | null;
  /** The origin the frame's messages must come from (the site's player, or the shell's player page). */
  origin: string | null;
  window: ClipWindow;
}
interface PanelState {
  phase: Phase;
  why: Why | null;
  launch: Launch | null;
  n: number;
}

/** Where a clip starts from: the notice first (until it has been read), then the frame; or the strum when the frame cannot be tried. */
function startState(clip: Clip | null, api: VideoApi, asked: boolean, n: number): PanelState {
  if (!clip) return { phase: 'notice', why: null, launch: null, n };
  if (!api.online()) return { phase: 'failed', why: 'offline', launch: null, n };
  if (clip.embeddable === false) return { phase: 'failed', why: 'blocked', launch: null, n };
  if (!asked && !api.acknowledged) return { phase: 'notice', why: null, launch: null, n };
  const window: ClipWindow = { startSec: clip.startSec, endSec: clip.endSec };
  // In the shell the player goes through its loopback page (a `tauri://` page sends the player no Referer, which it answers with
  // "Error 153"): the address comes from the engine, so the frame waits for it. On the web the player's own address is used.
  if (api.services.loopbackPlayer) return { phase: 'loading', why: null, launch: { n, videoId: clip.videoId, src: null, origin: null, window }, n };
  return { phase: 'loading', why: null, launch: { n, videoId: clip.videoId, src: embedUrl(clip.videoId, clip, api.pageOrigin()), origin: EMBED_ORIGIN, window }, n };
}

/** How long the player may stay silent before the strum plays instead, and when the box starts saying it is still loading. */
const LOAD_WAIT_MS = 15_000;
const SLOW_AFTER_MS = 5000;

const labelKey = (l: ClipLabel) => `chords.video.label.${l}` as const;

export interface VideoPanelProps {
  itemKey: string;
  voicing: Voicing;
  parsed: ParsedChord | null;
  /** The chord's spoken name, for the panel's name. */
  name: string;
  /** The box's text alternative. */
  boxLabel: string;
  lit: Lit | null;
  /** `inline`: beside the shape in its row on a wide screen. `float`: a card in the corner. Either is a sheet over the lower half on a phone. */
  placement: 'inline' | 'float';
}

export function VideoPanel(props: VideoPanelProps) {
  const api = useVideos();
  if (api.openKey !== props.itemKey) return null;
  return <Panel {...props} />;
}

function Panel({ itemKey, voicing, parsed, name, boxLabel, lit, placement }: VideoPanelProps) {
  const api = useVideos();
  const apiRef = useRef(api);
  apiRef.current = api;
  const pattern = api.patternFor(voicing, parsed);
  const clips = pattern ? api.clipsFor(pattern) : [];
  const clip = clips[0] ?? null;
  const clipRef = useRef(clip);
  clipRef.current = clip;
  const patternId = pattern?.patternId ?? null;

  const [state, setState] = useState<PanelState>(() => startState(clip, api, false, 1));
  const [note, setNote] = useState('');
  const [timeKnown, setTimeKnown] = useState(false);
  const time = useRef<number | null>(null);
  const [field, setField] = useState(String(clip?.startSec ?? 0));
  const [ownOpen, setOwnOpen] = useState(false);
  const [ownText, setOwnText] = useState('');
  const [ownError, setOwnError] = useState(false);
  const root = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const frameLoaded = useRef(false);
  const [slow, setSlow] = useState(false);
  const item = useRef({ key: itemKey, voicing });
  item.current = { key: itemKey, voicing };

  const restart = (c: Clip, asked: boolean): void => {
    time.current = null;
    setTimeKnown(false);
    setState((cur) => startState(c, apiRef.current, asked, cur.n + 1));
  };

  // On open the panel takes focus and comes into view.
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, []);

  // No clip left (the last one was called wrong): the panel goes with it.
  const none = clip === null;
  useEffect(() => {
    if (none) apiRef.current.close();
  }, [none]);

  // A different clip comes first (wrong video, own link): it starts afresh, past the notice the player has already read.
  const clipId = clip?.videoId ?? null;
  const seen = useRef(clipId);
  useEffect(() => {
    if (seen.current === clipId) return;
    seen.current = clipId;
    const c = clipRef.current;
    if (!c) return;
    setField(String(c.startSec ?? 0));
    setNote('');
    setState((cur) => (cur.phase === 'notice' ? cur : startState(c, apiRef.current, true, cur.n + 1)));
    time.current = null;
    setTimeKnown(false);
  }, [clipId]);

  const live = state.phase === 'loading' || state.phase === 'ready';
  const launchOrigin = state.launch?.origin ?? null;
  const launchN = state.launch?.n ?? 0;
  useEffect(() => {
    frameLoaded.current = false;
  }, [launchN]);
  const post = (): void => {
    // Only the site's own player is asked, and only once its page is there (before that the frame is still the page's own, and the browser warns).
    if (launchOrigin !== EMBED_ORIGIN || !frameLoaded.current) return;
    try {
      frame.current?.contentWindow?.postMessage(LISTENING_MESSAGE, EMBED_ORIGIN);
    } catch {
      // The frame is gone or not ready: the next try says it again.
    }
  };

  // The shell's player page: its address comes from the engine (the listener starts now, after the notice, not before).
  const needsAddress = state.phase === 'loading' && state.launch !== null && state.launch.src === null;
  const addressN = state.launch?.n ?? 0;
  useEffect(() => {
    const ask = apiRef.current.services.loopbackPlayer;
    const pending = state.launch;
    if (!needsAddress || !pending || !ask) return;
    let current = true;
    const fail = (): void => setState((cur) => (cur.launch?.n === pending.n ? { ...cur, phase: 'failed', why: 'error', launch: null } : cur));
    ask().then(
      (base) => {
        if (!current) return;
        let src: string;
        try {
          src = loopbackPlayerUrl(base, pending.videoId, pending.window);
        } catch {
          fail();
          return;
        }
        setState((cur) => (cur.launch?.n === pending.n && cur.launch.src === null ? { ...cur, launch: { ...cur.launch, src, origin: new URL(src).origin } } : cur));
      },
      () => current && fail(),
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one request per launch
  }, [needsAddress, addressN]);

  // What the player says: only from this frame and the origin it was loaded from. Anything else is ignored.
  useEffect(() => {
    if (!live || launchOrigin === null) return;
    const onMessage = (e: MessageEvent): void => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== launchOrigin) return;
      const m = readPlayerMessage(e.data);
      if (!m) return;
      if (m.kind === 'error') {
        setState((cur) => ({ ...cur, phase: 'failed', why: 'error', launch: null }));
        return;
      }
      if (m.kind === 'time') {
        time.current = m.sec;
        setTimeKnown(true);
      }
      setState((cur) => (cur.phase === 'loading' ? { ...cur, phase: 'ready' } : cur));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [live, state.n, launchOrigin]);

  // Until the player speaks, ask it to start (it may not be listening yet when the frame loads), and give up after a few seconds.
  const loading = state.phase === 'loading';
  // The first load of the player page can be slow (its scripts come from the site): the box says it is loading, then that it is still
  // loading, and the strum takes over only after a long silence. A player that reports an error does not wait for this.
  const waitMs = api.services.loadTimeoutMs ?? LOAD_WAIT_MS;
  useEffect(() => {
    setSlow(false);
    if (!loading) return;
    const ask = setInterval(post, 500);
    const slowly = setTimeout(() => setSlow(true), Math.min(SLOW_AFTER_MS, waitMs / 2));
    const give = setTimeout(() => setState((cur) => (cur.phase === 'loading' ? { ...cur, phase: 'failed', why: 'timeout', launch: null } : cur)), waitMs);
    return () => {
      clearInterval(ask);
      clearTimeout(slowly);
      clearTimeout(give);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `post` reads refs and the launch's origin, which change with `n`
  }, [loading, state.n, waitMs, launchOrigin]);

  // The strum is the fallback: it plays once each time the clip fails.
  const failed = state.phase === 'failed';
  useEffect(() => {
    if (failed) apiRef.current.player.play(item.current);
  }, [failed, state.n]);

  if (!clip || !pattern || patternId === null) return null;

  const title = clip.title ?? chordsCopy('chords.video.ownTitle');
  const open = watchUrl(clip.videoId, clip.startSec);
  const onKey = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      api.close();
    }
  };
  const said = (text: string): void => {
    setNote(text);
    api.announce(text);
  };

  const failText = ((): string => {
    if (state.why === 'offline') return chordsCopy('chords.video.failedOffline');
    if (state.why === 'blocked') return chordsCopy('chords.video.failedBlocked');
    return api.webOrigin() ? chordsCopy('chords.video.failed') : chordsCopy('chords.video.failedShell');
  })();

  const accept = (): void => {
    api.acknowledge();
    restart(clip, true);
  };
  const right = (): void => {
    const t = time.current;
    api.edit(patternId, (o) => markRight(o, clip.videoId, clip.startSec ?? (t === null ? null : Math.floor(t))));
    said(chordsCopy('chords.video.rightDone'));
  };
  const startHere = (): void => {
    const t = Math.floor(time.current ?? 0);
    api.edit(patternId, (o) => setStartOf(o, clip.videoId, t));
    said(chordsCopy('chords.video.startHereDone', { time: timeText(t) }));
  };
  const nudge = (delta: number): void => setField(String(Math.max(0, Math.round((Number(field) || 0) + delta))));
  const useField = (): void => {
    const t = Math.max(0, Math.round(Number(field) || 0));
    api.edit(patternId, (o) => setStartOf(o, clip.videoId, t));
    setField(String(t));
    restart({ ...clip, startSec: t }, true);
    said(chordsCopy('chords.video.startHereDone', { time: timeText(t) }));
  };
  const wrong = (): void => {
    if (clips.length === 1) api.announce(chordsCopy('chords.video.wrongLast'));
    api.edit(patternId, (o) => hideVideo(o, clip.videoId));
  };
  const submitOwn = (): void => {
    const link = parseVideoLink(ownText);
    if (!link) {
      setOwnError(true);
      return;
    }
    api.edit(patternId, (o) => setOwnVideo(o, link));
    setOwnOpen(false);
    setOwnText('');
    setOwnError(false);
    said(chordsCopy('chords.video.rightDone'));
  };

  const channelLine = clip.own ? null : clip.channel !== null ? chordsCopy('chords.video.channel', { channel: clip.channel }) : chordsCopy('chords.video.channelUnknown');
  return (
    <section ref={root} className="ch-clip" data-testid="clip-panel" data-placement={placement} data-phase={state.phase} tabIndex={-1} aria-label={chordsCopy('chords.video.panel', { name })} onKeyDown={onKey}>
      <div className="ch-clip-main">
        <div className="ch-clip-stage" data-testid="clip-stage">
          {state.launch?.src ? (
            <iframe
              key={state.launch.n}
              ref={frame}
              className="ch-clip-frame"
              data-testid="clip-frame"
              src={state.launch.src}
              title={chordsCopy('chords.video.frameTitle', { title })}
              sandbox="allow-scripts allow-same-origin allow-presentation"
              allow="autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              loading="lazy"
              onLoad={() => {
                frameLoaded.current = true;
                post();
              }}
            />
          ) : null}
          {state.phase === 'notice' ? (
            <div className="ch-clip-cover">
              <p className="ch-clip-notice" data-testid="clip-notice">
                {chordsCopy('chords.video.notice')}
              </p>
              <Button label={chordsCopy('chords.video.noticeAccept')} variant="primary" size="compact" onClick={accept} data-testid="clip-accept" />
            </div>
          ) : null}
          {state.phase === 'loading' ? (
            <p className="ch-clip-wait" role="status">
              {slow ? chordsCopy('chords.video.loadingSlow') : chordsCopy('chords.video.loading')}
            </p>
          ) : null}
          {state.phase === 'failed' ? (
            <div className="ch-clip-cover">
              <p className="ch-clip-fail" role="status" data-testid="clip-failed">
                {failText}
              </p>
            </div>
          ) : null}
        </div>

        <div className="ch-clip-side">
          <ChordBox diagram={toChordDiagram(voicing)} label={boxLabel} className="ch-box-clip" lit={lit} />
          <div className="ch-clip-info">
            <h3 className="ch-clip-title" data-testid="clip-title">
              {title}
            </h3>
            {channelLine !== null ? <p className="ch-meta">{channelLine}</p> : null}
            <p className="ch-clip-label" data-testid="clip-label" data-label={clip.label}>
              {chordsCopy(labelKey(clip.label))}
            </p>
            {clip.shownAs !== null ? <p className="ch-meta">{chordsCopy('chords.video.shownAs', { text: clip.shownAs })}</p> : null}
            <p className="ch-meta ch-clip-start">{clip.startSec === null ? chordsCopy('chords.video.startsNone') : chordsCopy('chords.video.starts', { time: timeText(clip.startSec) })}</p>
          </div>
          <Button className="ch-clip-close" label={chordsCopy('chords.video.close')} variant="secondary" size="compact" onClick={() => api.close()} data-testid="clip-close" />
        </div>
      </div>

      <p className="ch-clip-note" role="status" data-testid="clip-note">
        {note}
        {api.saveFailed ? ` ${chordsCopy('chords.video.saveFailed')}` : ''}
      </p>

      <div className="ch-clip-actions">
        <a
          className={failed && !api.webOrigin() ? 'ch-clip-open ui-button ui-button-primary ui-button-compact' : 'ch-clip-open'}
          data-testid="clip-open"
          data-prominent={failed && !api.webOrigin() ? 'true' : undefined}
          href={open}
          target="_blank"
          rel="noopener noreferrer"
        >
          {chordsCopy('chords.video.open')}
        </a>
        {state.phase !== 'notice' ? <Button label={chordsCopy('chords.video.again')} variant="secondary" size="compact" onClick={() => restart(clip, true)} data-testid="clip-again" /> : null}
        {!clip.own ? <Button label={chordsCopy('chords.video.right')} variant="tonal" size="compact" onClick={right} data-testid="clip-right" /> : null}
        {timeKnown ? <Button label={chordsCopy('chords.video.startHere')} variant="tonal" size="compact" onClick={startHere} data-testid="clip-start-here" /> : null}
        <Button label={chordsCopy('chords.video.wrong')} variant="quiet" size="compact" onClick={wrong} data-testid="clip-wrong" />
        <Button label={chordsCopy('chords.video.own')} variant="quiet" size="compact" aria-expanded={ownOpen} onClick={() => setOwnOpen(!ownOpen)} data-testid="clip-own" />
      </div>

      {!timeKnown && state.phase !== 'notice' ? (
        <div className="ch-clip-field" data-testid="clip-start-field">
          <label htmlFor={`clip-sec-${itemKey}`} className="ch-meta">
            {chordsCopy('chords.video.startField')}
          </label>
          <Button label="-5" aria-label={chordsCopy('chords.video.earlier')} variant="quiet" size="compact" onClick={() => nudge(-5)} />
          <input id={`clip-sec-${itemKey}`} className="ch-clip-sec" type="number" inputMode="numeric" min={0} step={1} value={field} onChange={(e) => setField(e.target.value)} />
          <Button label="+5" aria-label={chordsCopy('chords.video.later')} variant="quiet" size="compact" onClick={() => nudge(5)} />
          <Button label={chordsCopy('chords.video.startSet')} variant="secondary" size="compact" onClick={useField} />
        </div>
      ) : null}

      {ownOpen ? (
        <form
          className="ch-clip-own"
          onSubmit={(e) => {
            e.preventDefault();
            submitOwn();
          }}
        >
          <label htmlFor={`clip-own-${itemKey}`} className="ch-meta">
            {chordsCopy('chords.video.ownLabel')}
          </label>
          <input
            id={`clip-own-${itemKey}`}
            className="ch-clip-link"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={ownText}
            aria-describedby={`clip-own-hint-${itemKey}`}
            aria-invalid={ownError}
            onChange={(e) => {
              setOwnText(e.target.value);
              setOwnError(false);
            }}
          />
          <p id={`clip-own-hint-${itemKey}`} className="ch-meta">
            {chordsCopy('chords.video.ownHint')}
          </p>
          {ownError ? (
            <p className="ch-error" role="alert" data-testid="clip-own-error">
              {chordsCopy('chords.video.ownError')}
            </p>
          ) : null}
          <div className="ch-clip-actions">
            <Button label={chordsCopy('chords.video.ownUse')} variant="primary" size="compact" type="submit" />
            <Button label={chordsCopy('chords.video.ownCancel')} variant="quiet" size="compact" onClick={() => setOwnOpen(false)} />
          </div>
        </form>
      ) : null}
    </section>
  );
}
