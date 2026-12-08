/** The Progress bubble's measure (pure): progress toward the next rank, the bar at the top of the Progress screen. */
import type { Configs, PlayerProfile } from '../../core/types.ts';
import { copy, type CopyKey } from '../../ui/copy/copy.ts';
import { rankBar } from '../screens/results/model.ts';

export interface BubbleView {
  /** The rank shown inside the ring; null while there is nothing to show yet (a new player), so the ring is plain. */
  rank: number | null;
  /** 0..1: how far round the ring runs. 0 for a new player. */
  fraction: number;
  /** The ring is full because XP is there but the next rank also asks for a difficulty (it is not a finished rank). */
  gated: boolean;
  /** What a screen reader hears: the measure in words. */
  label: string;
}

/** What the bubble shows for a profile: rank inside, the way to the next rank round it. No profile or no XP: a plain empty ring. */
export function bubbleView(cfg: Configs, profile: Pick<PlayerProfile, 'xp' | 'rank'> | undefined): BubbleView {
  if (!profile || profile.xp <= 0) return { rank: null, fraction: 0, gated: false, label: copy('nav.progress.empty') };
  const rb = rankBar(cfg, profile);
  const vars = { n: rb.rank, total: rb.total, pct: Math.floor(rb.fraction * 100), next: rb.rank + 1, level: rb.next?.minLevel ?? 0 };
  const key: CopyKey = !rb.next ? 'nav.progress.bubble.top' : rb.needsLevel ? 'nav.progress.bubble.gated' : 'nav.progress.bubble';
  return { rank: rb.rank, fraction: rb.fraction, gated: rb.needsLevel, label: copy(key, vars) };
}
