/**
 * Dev-only story page for the calibration screen: `/src/app/screens/calibration/story/index.html` on the Vite dev
 * server. It renders the real `CalibrationCard` on scripted fake services and freezes the run at one moment, for the
 * screenshots in docs/screenshots/calibrate-plain/ (e2e/calibrate-plain-shots.spec.ts).
 * Query: scene=idle|measuring|repeat|failed|result|play-along|play-along-result (`repeat`: the burst playing a second
 * time), theme=dark, mic=<name> (the one microphone listed; absent: none reported), mics=<a>|<b> (two microphones:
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
import { CalibrationCard } from '../CalibrationCard.tsx';
import { fakePicker } from '../../../input-picker-fake.ts';
import { fakeServices, loopbackBad, loopbackOk, playAlongOk } from '../test-services.ts';
import '../calibration.css';
import './story.css';

const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get('theme') ?? 'light';
const scene = params.get('scene') ?? 'idle';
const mic = params.get('mic');

const svc = fakeServices({ output: scene.startsWith('play-along') ? 'wired' : 'speakers' });
const mics = (params.get('mics') ?? '').split('|').filter((x) => x !== '');
svc.inputs = fakePicker({
  devices: mics.length >= 2 ? mics.map((label, i) => ({ id: `mic${i + 1}`, label })) : mic ? [{ id: 'mic1', label: mic }] : [],
  gone: params.get('micGone') === '1',
});
svc.runLoopback = (x) =>
  new Promise((resolve) => {
    // Frozen part-way through the burst: five of its thirteen clicks have sounded (the second burst: three).
    if (scene === 'repeat') {
      for (let k = 0; k < 13; k++) x.onSound(k);
      x.onBurst(2);
    }
    for (let k = 0; k < (scene === 'repeat' ? 3 : scene === 'measuring' ? 5 : 13); k++) x.onSound(k);
    if (scene === 'result') resolve(loopbackOk({ rtlMs: 42 }));
    if (scene === 'failed') resolve(loopbackBad());
  });
svc.runPlayAlong = (x) =>
  new Promise((resolve) => {
    for (let k = 0; k < (scene === 'play-along' ? 3 : 8); k++) {
      x.onSound(k);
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
