import type { RefObject } from 'react';
import { copy } from '../../../ui/copy/copy.ts';
import { Glyph } from '../../../ui/primitives/index.ts';
import type { OnboardingState } from './flow.ts';
import { WizardFooter } from './WizardFooter.tsx';

export interface ReadyStepProps {
  headingRef: RefObject<HTMLHeadingElement | null>;
  state: OnboardingState;
  saving: 'first-piece' | 'home' | null;
  /** Difficulty 1 is scales for this instrument (PLAN R91): the first try is a scale. */
  scale: boolean;
  onBack: () => void;
  onFinish: (to: 'first-piece' | 'home') => void;
}

/**
 * Step 3, Ready: one large check mark and one action, "Start my first scale" (PLAN R91, the owner: the first try is a
 * difficulty 1 scale; an instrument without scales reads "Start my first piece" and opens a piece's cover). Nothing
 * technical is shown here (owner request, 2026-12-11): no difficulty, no XP, no delay figures, no table. The one extra
 * line, when the microphone was declined or a check was skipped, says what that means and where to do it later (ruling 13). Home stays reachable from the tab bar.
 */
export function ReadyStep({ headingRef, state, saving, scale, onBack, onFinish }: ReadyStepProps) {
  const micOff = state.mic !== 'granted';
  // Skipped checks are named once, with where to run them later (nothing about score, XP or ranking). A declined
  // microphone has its own line, so its checks are not listed twice.
  const skippedHear = !micOff && state.hear === 'skipped';
  const skippedTiming = !micOff && (state.timing === 'skipped' || state.timing === 'estimate');
  const skipped = skippedHear && skippedTiming ? 'both' : skippedHear ? 'hear' : skippedTiming ? 'timing' : null;
  return (
    <>
      <section className="ob-ready" data-testid="ob-ready">
        <span className="ob-ready-check" data-testid="ob-ready-check" aria-hidden="true">
          <Glyph id="check" />
        </span>
        <h1 ref={headingRef} tabIndex={-1} className="ob-title ob-ready-title">
          {copy('onboarding.ready.title')}
        </h1>
        <p className="ob-text ob-ready-body">{copy(skipped ? 'onboarding.ready.bodySkipped' : 'onboarding.ready.body')}</p>
        {skipped ? (
          <p className="ob-hint ob-ready-skipped" data-testid="ob-ready-skipped" data-skipped={skipped}>
            {copy(`onboarding.ready.skipped.${skipped}`)}
          </p>
        ) : null}
        {micOff ? (
          <p className="ob-hint ob-ready-off" data-testid="ob-ready-mic-off">
            {copy('onboarding.ready.micOff')}
          </p>
        ) : null}
      </section>
      <WizardFooter
        onBack={onBack}
        primary={{ label: copy(scale ? 'onboarding.ready.startScale' : 'onboarding.ready.start'), onClick: () => onFinish('first-piece'), loading: saving === 'first-piece', testId: 'ready-start' }}
      />
    </>
  );
}
