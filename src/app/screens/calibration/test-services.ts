// Test-only fakes for the calibration services (not shipped).
import type { PlatformCapabilities } from '../../../core/platform.ts';
import type { AudioRouteInfo, Calibration } from '../../../core/types.ts';
import { fakePicker } from '../../input-picker-fake.ts';
import type { InputPicker } from '../../input-picker.tsx';
import type { AudioPrefs, CalibrationServices, CalPlan, LoopbackOutcome, PlayAlongOutcome, SelfTestOutcome } from './services.ts';

export const route: AudioRouteInfo = {
  routeKey: 'r1',
  inputKind: 'built-in',
  outputMode: 'speakers',
  sampleRate: 48000,
  appliedProcessing: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
};

export const caps: PlatformCapabilities = { platform: 'web', outputLatencyReported: true, wakeLock: true, serviceWorker: true, persistentStorage: 'best-effort', osFamily: 'windows', displayMode: 'browser' };

export const cal = (over: Partial<Calibration> = {}): Calibration => ({
  routeKey: 'r1', platform: 'web', outputMode: 'speakers', method: 'loopback', roundTripMs: 42, spreadMs: 2, clicksDetected: 10, clickLeakDb: -30, noiseFloorDb: -70,
  templates: {}, sanityToneCents: null, aecSuspected: false, clockRateError: null, measuredAt: '2026-01-01T00:00:00Z', stale: false, ...over,
});

/** The plans `calibrationPlan` gives for the shipped budget (one burst of 10 + 3 clicks; 8 play-along clicks). */
export const speakerPlan = (): CalPlan => ({ sounds: 13, seconds: 6 });
export const headphonePlan = (): CalPlan => ({ sounds: 8, seconds: 10 });

export const checksSpeakers = (over: Partial<Record<SelfTestOutcome['items'][number]['id'], 'pass' | 'fail' | 'skipped'>> = {}): SelfTestOutcome => {
  const items: SelfTestOutcome['items'] = [
    { id: 'clicks', status: 'pass', reason: null },
    { id: 'clock-rate', status: 'pass', reason: null },
    { id: 'processing', status: 'pass', reason: null },
    { id: 'frame-rate', status: 'skipped', reason: 'no-probe' },
  ].map((i) => (over[i.id as keyof typeof over] ? { ...i, status: over[i.id as keyof typeof over] as 'pass' | 'fail' | 'skipped' } : i)) as SelfTestOutcome['items'];
  return { passed: items.every((i) => i.status !== 'fail'), items, diagnosticsJson: '{"kind":"audio-self-test"}' };
};
export const checksHeadphones = (): SelfTestOutcome => ({
  passed: true,
  items: [
    { id: 'clicks', status: 'skipped', reason: 'headphones' },
    { id: 'clock-rate', status: 'pass', reason: null },
    { id: 'processing', status: 'pass', reason: null },
    { id: 'frame-rate', status: 'skipped', reason: 'no-probe' },
  ],
  diagnosticsJson: '{"kind":"audio-self-test"}',
});

export const loopbackOk = (over: Partial<LoopbackOutcome> = {}): LoopbackOutcome => ({ accepted: true, failure: null, rtlMs: 42, madMs: 2, clicksFound: 10, clicksScheduled: 10, aecSuspected: false, calibration: cal(), checks: checksSpeakers(), ...over });
export const loopbackBad = (): LoopbackOutcome => ({ accepted: false, failure: 'too-few-clicks', rtlMs: null, madMs: null, clicksFound: 2, clicksScheduled: 10, aecSuspected: false, calibration: null, checks: checksSpeakers({ clicks: 'fail' }) });
export const playAlongOk = (over: Partial<PlayAlongOutcome> = {}): PlayAlongOutcome => ({
  accepted: true, failure: null, rtlMs: 60, madMs: 8, notesFound: 8, clicks: 8, offsetsMs: [60, 70, 50, 60, 65, 55, 60, 60], calibration: cal({ method: 'play-along', outputMode: 'wired' }), checks: checksHeadphones(), ...over,
});
export const playAlongBad = (): PlayAlongOutcome => ({ accepted: false, failure: 'too-few-notes', rtlMs: null, madMs: null, notesFound: 1, clicks: 8, offsetsMs: [null, null, null, null, null, null, null, 60], calibration: null, checks: checksHeadphones() });

export interface FakeCal extends CalibrationServices {
  calls: string[];
  saved: Calibration[];
  exported: string[];
}

export function fakeServices(o: { inputs?: InputPicker; caps?: Partial<PlatformCapabilities>; loopback?: LoopbackOutcome[]; playAlong?: PlayAlongOutcome[]; output?: AudioPrefs['outputMode']; route?: AudioRouteInfo } = {}): FakeCal {
  const loopback = [...(o.loopback ?? [loopbackOk()])];
  const playAlong = [...(o.playAlong ?? [playAlongOk()])];
  let prefs: AudioPrefs = { outputMode: o.output ?? 'speakers' };
  const s: FakeCal = {
    calls: [],
    saved: [],
    exported: [],
    capabilities: { ...caps, ...o.caps },
    maxRtlMs: 120,
    plan: (mode) => (mode === 'speakers' ? speakerPlan() : headphonePlan()),
    prefs: () => prefs,
    setPrefs: async (p) => {
      prefs = { ...prefs, ...p };
      s.calls.push(`prefs:${JSON.stringify(p)}`);
    },
    inputs: o.inputs ?? fakePicker({ devices: [{ id: 'mic1', label: 'Built-in mic' }] }),
    unlock: () => {
      s.calls.push('unlock');
      return Promise.resolve(o.route ?? route);
    },
    runLoopback: async (x) => {
      s.calls.push('loopback');
      // The first click of the burst, as the real run reports it.
      x.onSound(0);
      return loopback.shift() ?? loopbackBad();
    },
    runPlayAlong: async (x) => {
      s.calls.push('playalong');
      x.onSound(0);
      return playAlong.shift() ?? playAlongBad();
    },
    save: async (c) => {
      s.saved.push(c);
    },
    exportDiagnostics: (j) => {
      s.exported.push(j);
    },
  };
  return s;
}
