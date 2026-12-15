/**
 * One burst and nothing else (PLAN R95; before it, owner feedback: "I'm hearing a bunch of clicks and sounds that aren't
 * depicted on the screen"). This records what a calibration run asks of a FakeAudioBackend (the log of every sounding
 * call) and compares it with what the run reported: on speakers the clicks of one burst, each reported once so the bar
 * can fill, and no tone, no count-in and no other sound; a new sounding call fails here. The run's default behaviour is
 * unchanged by `progress`.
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

/**
 * What the backend was asked to sound, as [what the screen shows, how many sounds]: the calibration clicks, which are
 * one burst whatever sounds they are in. Any other sounding call throws: a tone, a count-in (a scheduled take), notes.
 */
function sounded(fb: FakeAudioBackend, stage: CalibrationStageId): [CalibrationStageId, number][] {
  let clicks = 0;
  for (const c of fb.log.calls) {
    if (c.method === 'playCalibrationClicks') continue;
    if (c.method === 'playTone' || c.method === 'scheduleTake' || c.method === 'playNotes' || c.method === 'playClicks') {
      throw new Error(`calibration played ${c.method}: only the one burst may sound`);
    }
  }
  for (const call of fb.log.calibrationClicks) clicks += call.times.length;
  expect(fb.log.tones).toHaveLength(0);
  expect(fb.log.scheduledTakes).toHaveLength(0);
  return clicks ? [[stage, clicks]] : [];
}

describe('a calibration run sounds one burst and reports each of its clicks', () => {
  it('speakers: the burst is the only sound (no tone, no count-in), and each of its clicks is reported once', async () => {
    const fb = new FakeAudioBackend({ sampleRate: 48000, loopback: { rtlSec: 0.04, gainDb: -12 }, route: { reportedLatencySec: 0.02 } });
    const r = recorder();
    const run = await runLoopbackCalibration(deps(fb), { route: route(fb), timbre: 'classic', progress: r.progress });
    await runSelfTest(deps(fb), { route: route(fb), capabilities: fb.capabilities, timbre: 'classic', loopback: run, clock: { ok: true, error: 0, recreated: false, state: 'ok' }, progress: r.progress });
    const played = sounded(fb, 'timing');
    const plan = calibrationPlan(budget, 'speakers');
    // The burst is everything that sounded, with exactly the plan's number of clicks, each reported once.
    expect(played).toEqual([['timing', plan.sounds]]);
    expect(r.shown.stages).toEqual(['timing']);
    expect(r.shown.sounds.get('timing')).toBe(plan.sounds);
    expect([...r.shown.sounds.values()].reduce((a, b) => a + b, 0)).toBe(plan.sounds);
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
    expect(calibrationPlan(budget, 'wired')).toMatchObject({ stage: 'play-along', sounds: clicks });
  });

  it('the self-test alone (no burst to reuse) plays one burst of its own and nothing else', async () => {
    const fb = new FakeAudioBackend({ sampleRate: 48000, loopback: { rtlSec: 0.04, gainDb: -12 } });
    const r = recorder();
    await runSelfTest(deps(fb), { route: route(fb), capabilities: fb.capabilities, timbre: 'classic', clock: { ok: true, error: 0, recreated: false, state: 'ok' }, progress: r.progress });
    const played = sounded(fb, 'timing');
    expect(played).toEqual([['timing', calibrationPlan(budget, 'speakers').sounds]]);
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
