/**
 * One owner for the microphone.
 *
 * The backend has one microphone and one capture slot, and several features use them: a try, Match a note (and the
 * wizard's "Hear you", through the same engine), the Tuner and the timing check. None of them closes the microphone or
 * stops a capture on the backend by itself any more. Each takes a lease here, and this registry is the only caller of
 * `AudioBackend.releaseInput`:
 *
 * - A lease keeps the microphone open. It is closed only when a holder lets go asking for that (`release({ close:
 *   true })`, the Tuner and Match a note) and nobody else holds a lease, or by `closeNow` (the page was hidden).
 * - A lease that is `capturing` claims the capture slot. The Tuner is unavailable while another lease is capturing
 *   (`capturingBesides`). A holder that can be interrupted (`onRevoke`, the Tuner) is stopped at once, synchronously,
 *   when another feature claims the slot, so it never stops that feature's capture afterwards.
 * - `reopen` opens the microphone again when this registry closed it, for a holder that had opened it earlier.
 *
 * No DOM, no timers: the composition root builds one per app and hands it to the session and the pitch engines.
 */
import type { AudioBackend } from '../core/platform.ts';

/** Who holds the microphone: a try (from its read-through to its end), Match a note and "Hear you", the Tuner, a timing check. */
export type InputUser = 'try' | 'match' | 'tuner' | 'calibration';

export interface InputLease {
  readonly user: InputUser;
  /** False once released or revoked. */
  readonly held: boolean;
  /** Claims (true) or gives up (false) the capture slot, keeping the microphone open either way. */
  setCapturing(on: boolean): void;
  /**
   * Lets go. With `close`, the microphone is closed as well when nobody else holds it (an open still in flight is
   * abandoned). Idempotent.
   */
  release(o?: { close?: boolean }): void;
}

export interface LeaseOptions {
  /** Claim the capture slot from the start (default false: only keep the microphone open). */
  capturing?: boolean;
  /**
   * This holder can be interrupted: called synchronously when another feature claims the capture slot. Stop the
   * capture inside the call. The lease is already released when it runs.
   */
  onRevoke?: () => void;
}

/** The part of the backend the registry drives. */
export type InputLeaseAudio = Pick<AudioBackend, 'unlock' | 'releaseInput'> & { setInputEnabled?(on: boolean): void };

interface Held {
  user: InputUser;
  capturing: boolean;
  onRevoke: (() => void) | null;
  held: boolean;
}

export class InputLeases {
  private readonly leases = new Set<Held>();
  private readonly listeners = new Set<() => void>();
  /** This registry closed the microphone and has not opened it since. */
  private closed = false;
  private reopening: Promise<void> | null = null;

  constructor(private readonly audio: InputLeaseAudio) {}

  acquire(user: InputUser, o: LeaseOptions = {}): InputLease {
    const h: Held = { user, capturing: false, onRevoke: o.onRevoke ?? null, held: true };
    this.leases.add(h);
    const setCapturing = (on: boolean): void => {
      if (!h.held || h.capturing === on) return;
      h.capturing = on;
      if (on) this.revokeOthers(h);
      this.changed();
    };
    const lease: InputLease = {
      user,
      get held() {
        return h.held;
      },
      setCapturing,
      release: (r) => {
        if (h.held) {
          h.held = false;
          this.leases.delete(h);
          this.changed();
        }
        if (r?.close) this.closeIfFree();
      },
    };
    if (o.capturing) {
      h.capturing = true;
      this.revokeOthers(h);
    }
    this.changed();
    return lease;
  }

  /** True while a holder other than `user` has the capture slot: `user` must not open a capture. */
  capturingBesides(user: InputUser): boolean {
    for (const h of this.leases) if (h.capturing && h.user !== user) return true;
    return false;
  }

  /** True while `user` has the capture slot. */
  capturing(user: InputUser): boolean {
    for (const h of this.leases) if (h.capturing && h.user === user) return true;
    return false;
  }

  /** True while `user` holds a lease. */
  heldBy(user: InputUser): boolean {
    for (const h of this.leases) if (h.user === user) return true;
    return false;
  }

  /** True while anybody holds a lease. */
  get anyHeld(): boolean {
    return this.leases.size > 0;
  }

  /** Calls `cb` whenever the holders or their capture claims change. Returns the way to stop. */
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  /**
   * Opens the microphone again if this registry closed it. A holder that opened the microphone before it took its
   * lease calls this before it captures. Rejects as `unlock` does.
   */
  reopen(): Promise<void> {
    if (this.reopening) return this.reopening;
    if (!this.closed) return Promise.resolve();
    this.audio.setInputEnabled?.(true);
    let p: Promise<unknown>;
    try {
      p = this.audio.unlock();
    } catch (e) {
      p = Promise.reject(e);
    }
    const done = p
      .then(() => {
        this.closed = false;
      })
      .finally(() => {
        if (this.reopening === done) this.reopening = null;
      });
    this.reopening = done;
    return done;
  }

  /** Closes the microphone when nobody holds a lease. Returns whether nobody did. */
  closeIfFree(): boolean {
    if (this.leases.size > 0) return false;
    this.close();
    return true;
  }

  /**
   * The page was hidden: the microphone closes whoever holds it. Holders that can be interrupted are stopped; the
   * others keep their lease and `reopen` when they next capture.
   */
  closeNow(): void {
    for (const h of [...this.leases]) if (h.onRevoke) this.revoke(h);
    this.close();
    this.changed();
  }

  /** The whole audio was closed elsewhere (the context too): the next `reopen` opens it again. */
  noteClosed(): void {
    this.closed = true;
  }

  private close(): void {
    this.closed = true;
    try {
      this.audio.releaseInput?.();
    } catch {
      // Nothing was open.
    }
  }

  private revokeOthers(by: Held): void {
    for (const h of [...this.leases]) if (h !== by && h.capturing && h.onRevoke) this.revoke(h);
  }

  private revoke(h: Held): void {
    h.held = false;
    this.leases.delete(h);
    try {
      h.onRevoke?.();
    } catch {
      // The holder's own stop failed; its lease is gone all the same.
    }
  }

  private changed(): void {
    for (const l of [...this.listeners]) l();
  }
}
