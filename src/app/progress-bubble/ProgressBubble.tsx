import './progress-bubble.css';
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Configs, PlayerProfile } from '../../core/types.ts';
import { Link, useRoute } from '../router.tsx';
import { bubbleView } from './model.ts';

export interface ProgressBubbleServices {
  configs: Configs;
  /** The player's profile; the composition root keeps it current after every try. */
  profile: { get(): PlayerProfile | undefined; subscribe(listener: () => void): () => void };
}

const Ctx = createContext<ProgressBubbleServices | null>(null);
export const ProgressBubbleServicesProvider = Ctx.Provider;

const R = 17;
const CIRCUMFERENCE = 2 * Math.PI * R;

/**
 * The Progress button of the app bar: a round bubble that is a link to Progress, with the way to the player's next rank
 * drawn as a ring round it and the rank inside. A new player sees a plain empty ring. Its name says the measure in words.
 */
export function ProgressBubble() {
  const services = useContext(Ctx);
  const route = useRoute();
  if (!services) return null;
  return <Inner services={services} current={route.def.tab === 'progress'} />;
}

function Inner({ services, current }: { services: ProgressBubbleServices; current: boolean }) {
  const profile = useSyncExternalStore(services.profile.subscribe, services.profile.get, services.profile.get);
  const v = bubbleView(services.configs, profile);
  const filled = Math.round(v.fraction * 1000) / 1000;
  return (
    <Link to="/progress" className="app-bubble" aria-label={v.label} title={v.label} data-testid="progress-bubble" data-fraction={filled} data-gated={v.gated || undefined} {...(current ? { 'aria-current': 'page' as const } : {})}>
      <svg className="app-bubble-ring" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
        <circle className="app-bubble-track" cx="20" cy="20" r={R} />
        {v.fraction > 0 ? <circle className="app-bubble-arc" cx="20" cy="20" r={R} transform="rotate(-90 20 20)" strokeDasharray={`${CIRCUMFERENCE * v.fraction} ${CIRCUMFERENCE}`} /> : null}
      </svg>
      {v.rank !== null ? <span className="app-bubble-rank" aria-hidden="true">{v.rank}</span> : null}
    </Link>
  );
}
