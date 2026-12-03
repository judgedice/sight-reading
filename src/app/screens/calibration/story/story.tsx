/**
 * Dev-only story page for the calibration screen: `/src/app/screens/calibration/story/index.html` on the Vite dev
 * server. It renders the real `CalibrationCard` on scripted fake services and freezes the run at one moment, for the
 * screenshots in docs/screenshots/calibrate-plain/ (e2e/calibrate-plain-shots.spec.ts).
 * Query: scene=idle|quick|timing|template|pitch|count-in|confirm|result|play-along|play-along-result, native=1 adds the
 * native steps, theme=dark, mic=<name> (the one microphone listed; absent: none reported), mics=<a>|<b> (two microphones:
 * the select), micGone=1 (the microphone chosen earlier is not there).
 * Its literals are dev labels, not product copy.
 */
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../app.css';
import '../../../../ui/tokens.css';
import '../../../../ui/primitives/primitives.css';
import { GlyphSprite } from '../../../../ui/primitives/Glyph.tsx';
import { copy } from '../../../../ui/copy/copy.ts';
import { withNativePhases } from '../../../compose/calibration-services.ts';
import { CalibrationCard } from '../CalibrationCard.tsx';
import type { CalStageId } from '../services.ts';
import { fakePicker } from '../../../input-picker-fake.ts';
import { fakeServices, headphonePlan, loopbackOk, playAlongOk, speakerPlan } from '../test-services.ts';
import '../calibration.css';
import './story.css';

const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get('theme') ?? 'light';
const scene = params.get('scene') ?? 'idle';
const native = params.get('native') === '1';
const mic = params.get('mic');

const ORDER: CalStageId[] = ['quick', 'timing', 'template', 'pitch', 'count-in', 'confirm'];
const COUNTS: Record<string, number> = { quick: 8, timing: 10, template: 6, pitch: 1, 'count-in': 4, confirm: 8 };

const svc = fakeServices({ output: scene.startsWith('play-along') ? 'wired' : 'speakers' });
svc.plan = (mode) => (mode === 'speakers' ? (native ? withNativePhases(speakerPlan(), 'speakers', true) : speakerPlan()) : headphonePlan());
const mics = (params.get('mics') ?? '').split('|').filter((x) => x !== '');
svc.inputs = fakePicker({
  devices: mics.length >= 2 ? mics.map((label, i) => ({ id: `mic${i + 1}`, label })) : mic ? [{ id: 'mic1', label: mic }] : [],
  gone: params.get('micGone') === '1',
});
svc.runLoopback = (x) =>
  new Promise((resolve) => {
    // Everything before the frozen step has played; the frozen step is mid-way, its first sounds lit.
    const upto = scene === 'result' ? ORDER.length : ORDER.indexOf(scene as CalStageId);
    ORDER.slice(0, Math.max(0, upto + (scene === 'result' ? 0 : 1)))
      .filter((id) => native || (id !== 'quick' && id !== 'confirm'))
      .forEach((id, i, all) => {
        x.onStage(id);
        const last = i === all.length - 1 && scene !== 'result';
        const n = last ? Math.min(COUNTS[id] ?? 1, id === 'timing' ? 4 : id === 'template' ? 3 : id === 'count-in' ? 2 : 1) : (COUNTS[id] ?? 0);
        if (id === 'quick' || id === 'confirm') return;
        for (let k = 0; k < n; k++) {
          x.onSound(id, k);
          if (id === 'timing' && (!last || k < n - 1)) x.onClick(k, true);
        }
      });
    if (scene === 'result') resolve(loopbackOk({ rtlMs: 42 }));
  });
svc.runPlayAlong = (x) =>
  new Promise((resolve) => {
    x.onStage('play-along');
    for (let k = 0; k < (scene === 'play-along' ? 3 : 8); k++) {
      x.onSound('play-along', k);
      if (scene === 'play-along' && k < 2) x.onNote(k, 60 + k);
    }
    if (scene === 'play-along-result') {
      playAlongOk().offsetsMs.forEach((ms, k) => x.onNote(k, ms));
      resolve(playAlongOk());
    }
  });

function Story() {
  useEffect(() => {
    if (scene === 'idle') return;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent === copy('onboarding.timing.start'));
    b?.click();
  }, []);
  return (
    <>
      <GlyphSprite />
      <main className="story">
        <div className="cal-screen" data-testid="screen-calibrate">
          <div className="cal-screen-head">
            <h1 className="cal-screen-title">{copy('action.calibrate')}</h1>
          </div>
          <CalibrationCard services={svc} onDone={() => undefined} />
        </div>
      </main>
    </>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Story />
  </StrictMode>,
);
