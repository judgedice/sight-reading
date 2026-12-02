/**
 * No sound without a step (owner feedback: "I'm hearing a bunch of clicks and sounds that aren't depicted on the
 * screen"). Every sound a calibration run asks of the backend must come back as a `CalibrationProgress` stage with one
 * `onSound` per sound, so the screen can name the step and pulse each click. This records what the run asks of a
 * FakeAudioBackend (the log of every sounding call) and compares it with what the run reported; a new sounding call
 * that reports nothing fails here. The native engine's own two loopbacks are covered the same way in
 * src/app/screens/calibration/calibration-phases.test.tsx. The run's default behaviour is unchanged by `progress`.
 */
import { describe, expect, it } from 'vitest';
import budgetJson from '../../config/measurement-budget.json';
import { createRng } from '../core/rng.ts';
import type { AudioRouteInfo, MeasurementBudget } from '../core/types.ts';
import { FakeAudioBackend } from '../testkit/fake-backend.ts';
import { calibrationPlan, runLoopbackCalibration, runPlayAlongCalibration, runSelfTest, type CalibrationDeps, type CalibrationStageId } from './index.ts';

const budget = (budgetJson as unknown as MeasurementBudget).calibration;

const deps = (fb: FakeAudioBackend): CalibrationDeps => ({ audio: fb, waitUntil: async (t) => fb.advanceTo(t), rng: createRng(1), budget, clockWall: () => '2026-11-18T12:00:00.000Z' });
const route = (fb: FakeAudioBackend, patch: Partial<AudioRouteInfo> = {}): AudioRouteInfo => ({
  routeKey: 'route-a',
  inputKind: 'built-in',
  outputMode: 'speakers',
  sampleRate: fb.sampleRate,
  appliedProcessing: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  reportedLatencySec: 0.02,
  ...patch,
});

type Shown = { stages: CalibrationStageId[]; sounds: Map<CalibrationStageId, number> };
const recorder = (): { shown: Shown; progress: { onStage(s: CalibrationStageId): void; onSound(s: CalibrationStageId, i: number): void } } => {
  const shown: Shown = { stages: [], sounds: new Map() };
  return {
    shown,
    progress: {
      onStage: (s) => shown.stages.push(s),
      onSound: (s) => shown.sounds.set(s, (shown.sounds.get(s) ?? 0) + 1),
    },
  };
};

/** What the backend was asked to sound, in call order, as [stage the screen must show, how many sounds]. */
function sounded(fb: FakeAudioBackend): [CalibrationStageId, number][] {
  const out: [CalibrationStageId, number][] = [];
  let clicks = 0;
  let takes = 0;
  let tones = 0;
  for (const c of fb.log.calls) {
    if (c.method === 'playCalibrationClicks') {
      const call = fb.log.calibrationClicks[clicks++];
      if (call) out.push([call.timbre === 'tick' ? 'timing' : 'template', call.times.length]);
    } else if (c.method === 'playTone') {
      tones++;
      out.push(['pitch', 1]);
    } else if (c.method === 'scheduleTake') {
      const take = fb.log.scheduledTakes[takes++];
      if (take) out.push(['count-in', take.clicks.filter((k) => k.countIn).length]);
    } else if (c.method === 'playNotes' || c.method === 'playClicks') {
      // Nothing else may sound during a calibration: a new kind of sound needs a stage and a place in this mapping.
      throw new Error(`calibration played ${c.method}, which has no step on screen`);
    }
  }
  expect(tones).toBe(fb.log.tones.length);
  return out;
}

describe('every sound of a calibration run is reported as a step', () => {
  it('speakers: timing clicks, template clicks, test tone and count-in each report their stage and one sound per sound, in the order they play', async () => {
    const fb = new FakeAudioBackend({ sampleRate: 48000, loopback: { rtlSec: 0.04, gainDb: -12 }, route: { reportedLatencySec: 0.02 } });
    const r = recorder();
    const run = await runLoopbackCalibration(deps(fb), { route: route(fb), timbre: 'classic', progress: r.progress });
    await runSelfTest(deps(fb), { route: route(fb), capabilities: fb.capabilities, timbre: 'classic', loopback: run, clock: { ok: true, error: 0, recreated: false, state: 'ok' }, progress: r.progress });
    const played = sounded(fb);
    // Every sounding call has a stage on screen, with exactly its number of sounds...
    for (const [stage, n] of played) expect(r.shown.sounds.get(stage), stage).toBe(n);
    expect(r.shown.stages).toEqual(played.map(([stage]) => stage));
    // ...and the screen's step list is the same list: nothing played that the plan does not name, nothing named that did not play.
    expect(r.shown.stages).toEqual(calibrationPlan(budget, 'speakers').stages.map((s) => s.id));
    expect([...r.shown.sounds.values()].reduce((a, b) => a + b, 0)).toBe(played.reduce((a, [, n]) => a + n, 0));
  });

  it('headphones: the play-along clicks report their stage, and the self-test that follows makes no sound', async () => {
    const fb = new FakeAudioBackend({ sampleRate: 48000, route: { reportedLatencySec: 0.025 } });
    const r = recorder();
    await runPlayAlongCalibration(deps(fb), { route: route(fb, { outputMode: 'wired' }), timbre: 'classic', progress: r.progress });
    await runSelfTest(deps(fb), { route: route(fb, { outputMode: 'wired' }), capabilities: fb.capabilities, timbre: 'classic', clock: { ok: true, error: 0, recreated: false, state: 'ok' }, progress: r.progress });
    const clicks = fb.log.calibrationClicks.reduce((a, c) => a + c.times.length, 0);
    expect(clicks).toBe(budget.playAlong.clicks);
    expect(fb.log.tones).toHaveLength(0);
    expect(fb.log.scheduledTakes).toHaveLength(0);
    expect(r.shown.stages).toEqual(['play-along']);
    expect(r.shown.sounds.get('play-along')).toBe(clicks);
    expect(r.shown.stages).toEqual(calibrationPlan(budget, 'wired').stages.map((s) => s.id));
  });

  it('the self-test alone (no loopback to reuse) reports the sounds it plays itself', async () => {
    const fb = new FakeAudioBackend({ sampleRate: 48000, loopback: { rtlSec: 0.04, gainDb: -12 } });
    const r = recorder();
    await runSelfTest(deps(fb), { route: route(fb), capabilities: fb.capabilities, timbre: 'classic', clock: { ok: true, error: 0, recreated: false, state: 'ok' }, progress: r.progress });
    const played = sounded(fb);
    for (const [stage, n] of played) expect(r.shown.sounds.get(stage), stage).toBe(n);
    expect(r.shown.stages).toEqual(played.map(([stage]) => stage));
  });

  it('progress is presentation only: the run schedules and measures exactly the same with and without it', async () => {
    const make = (): FakeAudioBackend => new FakeAudioBackend({ sampleRate: 48000, loopback: { rtlSec: 0.04, gainDb: -12 } });
    const a = make();
    const b = make();
    const without = await runLoopbackCalibration(deps(a), { route: route(a), timbre: 'classic' });
    const withIt = await runLoopbackCalibration(deps(b), { route: route(b), timbre: 'classic', progress: recorder().progress });
    expect(b.log.calibrationClicks).toEqual(a.log.calibrationClicks);
    expect(b.log.tones).toEqual(a.log.tones);
    expect(withIt.loopback).toEqual(without.loopback);
    expect(withIt.schedule).toEqual(without.schedule);
  });
});
