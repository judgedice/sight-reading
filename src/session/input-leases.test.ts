// The microphone's one owner: who holds it, who has the capture, and when it is closed and opened again.
import { describe, expect, it } from 'vitest';
import { InputLeases, type InputLeaseAudio } from './input-leases.ts';

function setup(unlock: () => Promise<unknown> = () => Promise.resolve()) {
  const log: string[] = [];
  const audio: InputLeaseAudio = {
    unlock: () => {
      log.push('unlock');
      return unlock() as never;
    },
    releaseInput: () => void log.push('releaseInput'),
    setInputEnabled: (on) => void log.push(`input:${on}`),
  };
  const leases = new InputLeases(audio);
  let changes = 0;
  leases.subscribe(() => void changes++);
  return { leases, log, changes: () => changes };
}

describe('InputLeases', () => {
  it('closes the microphone only when the last holder lets go asking for it', () => {
    const { leases, log } = setup();
    const session = leases.acquire('try');
    const tuner = leases.acquire('tuner', { capturing: true });
    tuner.release({ close: true });
    expect(log).toEqual([]);
    expect(tuner.held).toBe(false);
    // A holder that just lets go closes nothing: the session keeps its stream between tries.
    session.release();
    expect(log).toEqual([]);
    const again = leases.acquire('tuner', { capturing: true });
    again.release({ close: true });
    expect(log).toEqual(['releaseInput']);
    // Releasing twice is one release.
    again.release({ close: true });
    expect(leases.anyHeld).toBe(false);
  });

  it('says who must not capture: a holder that is capturing blocks every other user, a holder that only keeps the microphone open blocks nobody', () => {
    const { leases, changes } = setup();
    const session = leases.acquire('try');
    expect(leases.capturingBesides('tuner')).toBe(false);
    expect(leases.heldBy('try')).toBe(true);
    const before = changes();
    session.setCapturing(true);
    expect(changes()).toBe(before + 1);
    expect(leases.capturingBesides('tuner')).toBe(true);
    expect(leases.capturing('try')).toBe(true);
    expect(leases.capturingBesides('try')).toBe(false);
    session.setCapturing(false);
    expect(leases.capturingBesides('tuner')).toBe(false);
    session.release();
    expect(leases.heldBy('try')).toBe(false);
  });

  it('stops a holder that can give way, synchronously, when another claims the capture, and only then', () => {
    const { leases, log } = setup();
    const order: string[] = [];
    const tuner = leases.acquire('tuner', { capturing: true, onRevoke: () => order.push('tuner stopped') });
    const session = leases.acquire('try');
    expect(tuner.held).toBe(true);
    session.setCapturing(true);
    order.push('session captures');
    expect(order).toEqual(['tuner stopped', 'session captures']);
    expect(tuner.held).toBe(false);
    expect(leases.capturingBesides('try')).toBe(false);
    // The revoked holder's own release afterwards closes nothing while the session holds.
    tuner.release({ close: true });
    expect(log).toEqual([]);
    // A holder that cannot give way is left alone.
    const match = leases.acquire('match', { capturing: true });
    const cal = leases.acquire('calibration', { capturing: true });
    expect(match.held && cal.held).toBe(true);
  });

  it('opens the microphone again for a holder after it closed it, once, and not otherwise', async () => {
    const { leases, log } = setup();
    await leases.reopen();
    expect(log).toEqual([]);
    leases.acquire('match', { capturing: true }).release({ close: true });
    const a = leases.reopen();
    const b = leases.reopen();
    await Promise.all([a, b]);
    expect(log).toEqual(['releaseInput', 'input:true', 'unlock']);
    await leases.reopen();
    expect(log).toHaveLength(3);
  });

  it('a failed reopen is tried again by the next one', async () => {
    let fail = true;
    const { leases, log } = setup(() => (fail ? Promise.reject(new Error('denied')) : Promise.resolve()));
    leases.closeIfFree();
    await expect(leases.reopen()).rejects.toThrow('denied');
    fail = false;
    await leases.reopen();
    expect(log.filter((l) => l === 'unlock')).toHaveLength(2);
  });

  it('closeNow closes whoever holds: holders that can give way are stopped, the others reopen when they next capture', async () => {
    const { leases, log } = setup();
    let stopped = 0;
    const tuner = leases.acquire('tuner', { capturing: true, onRevoke: () => void stopped++ });
    const match = leases.acquire('match', { capturing: true });
    leases.closeNow();
    expect(stopped).toBe(1);
    expect(tuner.held).toBe(false);
    expect(match.held).toBe(true);
    expect(log).toEqual(['releaseInput']);
    await leases.reopen();
    expect(log).toEqual(['releaseInput', 'input:true', 'unlock']);
  });

  it('closeIfFree does nothing while anybody holds', () => {
    const { leases, log } = setup();
    const l = leases.acquire('tuner');
    expect(leases.closeIfFree()).toBe(false);
    expect(log).toEqual([]);
    l.release();
    expect(leases.closeIfFree()).toBe(true);
    expect(log).toEqual(['releaseInput']);
  });
});
