// @vitest-environment jsdom
/**
 * No sound without a step on screen (owner feedback, after the native pre-check and cross-check were added without
 * visuals: "I'm hearing a bunch of clicks and sounds that aren't depicted on the screen. I thought we fixed that.").
 *
 * The calibration services are built for real (`createCalibrationServices`) over a fake audio backend that logs every
 * sounding call, with and without the native service. The log is compared with what the run reported, and the run is
 * rendered in the real card, whose step list is compared with both: every phase that makes sound must be reported
 * before it sounds, must be a row of the list, and must be the highlighted row at some moment of the run. The run's own
 * sounds (clicks, tone, count-in) are compared with the same list in src/calibration/sounds-shown.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng.ts';
import type { ClockSeconds, PlatformCapabilities } from '../../core/platform.ts';
import { defaultAppSettings } from '../../store/defaults.ts';
import { MemoryKv, memoryRepos } from '../../store/test-data.ts';
import { FakeAudioBackend } from '../../testkit/fake-backend.ts';
import { NativeCalibration, NATIVE_LOOPBACK_CLICKS } from '../../platform/native/calibration.ts';
import type { LoopbackEstimate } from '../../platform/native/audio/ipc.ts';
import { nativeConfigs } from '../../platform/native/boot.ts';
import { mount, type Mounted } from '../../ui/primitives/test-render.ts';
import { CalibrationCard } from '../screens/calibration/CalibrationCard.tsx';
import type { CalStageId, CalibrationServices } from '../screens/calibration/services.ts';
import { appConfigs } from './configs.ts';
import { createCalibrationServices, NATIVE_PHASE_CLICKS } from './calibration-services.ts';
import { createValue } from './values.ts';

const caps: PlatformCapabilities = { platform: 'desktop', outputLatencyReported: true, wakeLock: false, serviceWorker: false, persistentStorage: 'best-effort', osFamily: 'linux', displayMode: 'browser' };

/** The engine's loopback is a sounding call: it plays 8 clicks. Everything the run asks the backend to sound goes in `order`. */
class SoundLoggingFake extends FakeAudioBackend {
  readonly order: string[] = [];
  report = { outputSec: 0.025, inputSec: 0.01, trust: 'A' as const, parts: { outBuffer: null, outDevice: null, outSafety: null, outStream: null, inBuffer: null, inDevice: null, inSafety: null, inStream: null } };
  latencyReport() {
    return this.report;
  }
  /** Paced: the engine's loopback takes a moment, as the real one takes about 2 s, so its step is on screen while it plays. */
  paced = false;
  async measureLoopback(): Promise<LoopbackEstimate> {
    this.order.push('sound:measureLoopback');
    if (this.paced) await new Promise((r) => setTimeout(r, 40));
    return { found: 8, scheduled: 8, roundTripMs: 37, madMs: 0.2, snrDb: 40, predictedMs: null };
  }
  async checkClockRate() {
    return { ok: true, error: 0, recreated: false };
  }
  override async playCalibrationClicks(times: ClockSeconds[], timbre: Parameters<FakeAudioBackend['playCalibrationClicks']>[1]): Promise<void> {
    this.order.push(`sound:playCalibrationClicks:${timbre}`);
    return super.playCalibrationClicks(times, timbre);
  }
  override async playTone(hz: number, durSec: number, at: ClockSeconds): Promise<void> {
    this.order.push('sound:playTone');
    return super.playTone(hz, durSec, at);
  }
  override async scheduleTake(...a: Parameters<FakeAudioBackend['scheduleTake']>): ReturnType<FakeAudioBackend['scheduleTake']> {
    this.order.push('sound:scheduleTake');
    return super.scheduleTake(...a);
  }
}

/**
 * `paced`: the run waits on a real timer between clock steps instead of at once, so the card renders between the
 * run's steps the way it does on a device (an all-microtask run would be batched into one render).
 */
function harness(o: { native: boolean; heard?: boolean; precheck?: boolean; paced?: boolean }) {
  const fb = new SoundLoggingFake({ sampleRate: 48000, ...(o.heard === false ? {} : { loopback: { rtlSec: 0.037, gainDb: -12 } }) });
  fb.paced = o.paced === true;
  const kv = new MemoryKv();
  const repos = memoryRepos(kv);
  const settings = createValue(defaultAppSettings());
  const native = o.native ? new NativeCalibration({ audio: fb, kv, repos }) : null;
  if (native && o.precheck === false) native.precheckDisabled = true;
  const services = createCalibrationServices({
    audio: fb,
    capabilities: caps,
    configs: nativeConfigs(appConfigs()),
    rng: createRng(3),
    settings,
    saveSettings: (s) => settings.set(s),
    saveCalibration: (c) => repos.calibrations.put(c),
    clockWall: () => '2026-11-18T12:00:00.000Z',
    timers: {
      setTimeout: (fn) => {
        fb.advanceTo(((fb.now() as number) + 0.1) as ClockSeconds);
        if (o.paced) return setTimeout(fn, 0);
        fn();
        return 0;
      },
    },
    inputDevices: async () => [],
    download: () => undefined,
    appBuild: 'test',
    kv,
    ...(native ? { native } : {}),
  });
  return { fb, services, native };
}

const planIds = (s: CalibrationServices): CalStageId[] => s.plan('speakers').stages.map((st) => st.id);

/** Runs the speaker run with progress logged into the same ordered list as the sounds. */
async function runLogged(h: ReturnType<typeof harness>) {
  const reported: CalStageId[] = [];
  const out = await h.services.runLoopback({
    onStage: (s) => {
      h.fb.order.push(`stage:${s}`);
      if (!reported.includes(s)) reported.push(s);
    },
    onSound: () => undefined,
    onClick: () => undefined,
  });
  return { out, reported };
}

describe('the native service reports a step before each sound it makes', () => {
  it('each engine loopback (pre-check, cross-check) is announced as its step just before it plays, and the plan lists exactly the steps the run reported', async () => {
    const h = harness({ native: true });
    const { out, reported } = await runLogged(h);
    expect(out.accepted).toBe(true);
    const order = h.fb.order;
    const loopbacks = order.flatMap((e, i) => (e === 'sound:measureLoopback' ? [i] : []));
    expect(loopbacks).toHaveLength(2);
    for (const i of loopbacks) expect(['stage:quick', 'stage:confirm'], `the entry before sound #${i}`).toContain(order[i - 1]);
    // One announced native step per sounding native call: a new engine sound without a step fails here.
    expect(order.filter((e) => e === 'stage:quick' || e === 'stage:confirm')).toHaveLength(h.fb.order.filter((e) => e === 'sound:measureLoopback').length);
    expect(reported).toEqual(['quick', 'timing', 'template', 'pitch', 'count-in', 'confirm']);
    expect(reported).toEqual(planIds(h.services));
    expect(h.native?.phases).toEqual(['quick', 'confirm']);
    // The run's own sounds sit between the two: pre-check, clicks, clicks, tone, count-in, cross-check.
    expect(order.filter((e) => e.startsWith('sound:')).map((e) => e.replace('sound:', ''))).toEqual(['measureLoopback', 'playCalibrationClicks:tick', 'playCalibrationClicks:classic', 'playTone', 'scheduleTake', 'measureLoopback']);
  });

  it('the web path is unchanged: no native step in the plan or in what the run reports, and no engine loopback', async () => {
    const h = harness({ native: false });
    const { reported } = await runLogged(h);
    expect(planIds(h.services)).toEqual(['timing', 'template', 'pitch', 'count-in']);
    expect(reported).toEqual(['timing', 'template', 'pitch', 'count-in']);
    expect(h.fb.order).not.toContain('sound:measureLoopback');
    expect(h.services.plan('wired').stages.map((s) => s.id)).toEqual(['play-along']);
  });

  it('headphones on native add no native step: the cross-check follows loopback runs only', async () => {
    const h = harness({ native: true });
    expect(h.services.plan('wired').stages.map((s) => s.id)).toEqual(['play-along']);
    expect(h.services.plan('bluetooth').stages.map((s) => s.id)).toEqual(['play-along']);
    expect(h.services.plan('speakers').seconds).toBe(harness({ native: false }).services.plan('speakers').seconds + 4);
  });

  it('with the pre-check switched off the pre-check does not sound and is not reported; a run that fails has no cross-check', async () => {
    const off = harness({ native: true, precheck: false });
    const a = await runLogged(off);
    expect(a.reported).toEqual(['timing', 'template', 'pitch', 'count-in', 'confirm']);
    expect(off.native?.phases).toEqual(['confirm']);
    const silent = harness({ native: true, heard: false });
    const b = await runLogged(silent);
    expect(b.out.accepted).toBe(false);
    expect(b.reported).toEqual(['quick', 'timing', 'template', 'pitch', 'count-in']);
    expect(silent.native?.phases).toEqual(['quick']);
  });

  it('the services and the engine agree on how many clicks the loopback plays', () => {
    expect(NATIVE_PHASE_CLICKS).toBe(NATIVE_LOOPBACK_CLICKS);
    expect(harness({ native: true }).services.plan('speakers').stages.filter((s) => s.id === 'quick' || s.id === 'confirm').map((s) => s.sounds)).toEqual([NATIVE_LOOPBACK_CLICKS, NATIVE_LOOPBACK_CLICKS]);
  });
});

describe('the card shows every step the run reports, highlighted in turn', () => {
  let current: Mounted | null = null;
  afterEach(() => {
    current?.unmount();
    current = null;
  });

  async function runInCard(h: ReturnType<typeof harness>) {
    current = mount(<CalibrationCard services={h.services} onDone={() => undefined} />);
    const card = document.querySelector('[data-testid="calibration-card"]') as HTMLElement;
    const highlighted: string[] = [];
    const seenNow = (): void => {
      const now = card.querySelector('.cal-stage-row[aria-current="step"]')?.getAttribute('data-stage');
      if (now && highlighted.at(-1) !== now) highlighted.push(now);
    };
    const observer = new MutationObserver(seenNow);
    observer.observe(card, { attributes: true, subtree: true, childList: true, attributeFilter: ['aria-current'] });
    // Outside act, so React renders between the run's timer ticks like it does for the player.
    const flag = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    flag.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Start calibration')?.click();
      for (let i = 0; i < 4000 && (card.getAttribute('data-step') === 'idle' || /running/.test(card.getAttribute('data-step') ?? '')); i++) await new Promise((r) => setTimeout(r, 1));
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      flag.IS_REACT_ACT_ENVIRONMENT = true;
      observer.disconnect();
    }
    const rows = (): string[] => [...card.querySelectorAll('.cal-stage-row')].map((r) => r.getAttribute('data-stage') ?? '');
    const status = (id: string): string | null => card.querySelector(`.cal-stage-row[data-stage="${id}"]`)?.getAttribute('data-status') ?? null;
    return { card, highlighted, rows, status };
  }

  it('native, speakers: Quick check, Measuring, Your click sound, Test tone, Double-checking and Final check are all rows, and each was the highlighted step', async () => {
    const h = harness({ native: true, paced: true });
    const { reported } = await runLogged(harness({ native: true }));
    const { card, highlighted, rows, status } = await runInCard(h);
    expect(card.getAttribute('data-step')).toBe('measured');
    // The rendered list is the plan, which is what the run reports and what the engine played.
    expect(rows()).toEqual(reported);
    expect(rows()).toEqual(['quick', 'timing', 'template', 'pitch', 'count-in', 'confirm']);
    expect(highlighted).toEqual(reported);
    expect(h.native?.phases).toEqual(['quick', 'confirm']);
    for (const id of h.native?.phases ?? []) expect(rows(), `a row for the ${id} phase`).toContain(id);
    const names = [...card.querySelectorAll('.cal-stage-row .cal-stage-name b')].map((n) => n.textContent);
    expect(names).toEqual(['Quick check', 'Measuring', 'Your click sound', 'Test tone', 'Double-checking', 'Final check']);
    expect(['quick', 'confirm'].map(status)).toEqual(['done', 'done']);
    // The native steps carry no mark per click: the engine reports them whole. The run's own steps do.
    expect(card.querySelectorAll('.cal-stage-row[data-stage="quick"] .cal-mark, .cal-stage-row[data-stage="quick"] .cal-dot')).toHaveLength(0);
    expect(card.querySelectorAll('.cal-stage-row[data-stage="template"] .cal-mark')).toHaveLength(6);
  });

  it('native with the pre-check off: the Quick check row reads as not needed, and no step is highlighted that did not sound', async () => {
    const h = harness({ native: true, precheck: false, paced: true });
    const { highlighted, status } = await runInCard(h);
    expect(highlighted).toEqual(['timing', 'template', 'pitch', 'count-in', 'confirm']);
    expect(status('quick')).toBe('skipped');
  });

  it('a run that cannot hear its clicks never reaches the Final check, and says so', async () => {
    const h = harness({ native: true, heard: false, paced: true });
    const { card, status } = await runInCard(h);
    expect(card.getAttribute('data-step')).toBe('loopback-failed');
    expect(status('quick')).toBe('done');
    expect(status('timing')).toBe('failed');
    expect(status('confirm')).toBe('skipped');
  });

  it('web: the list is the four steps the run plays, nothing else', async () => {
    const h = harness({ native: false, paced: true });
    const { highlighted, rows } = await runInCard(h);
    expect(rows()).toEqual(['timing', 'template', 'pitch', 'count-in']);
    expect(highlighted).toEqual(['timing', 'template', 'pitch', 'count-in']);
  });
});
