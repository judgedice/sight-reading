/** The two sections of Progress (NAVIGATION section 9): Overview (the rank ladder, bests, common slips) and History. */
import { copy } from '../../../ui/copy/copy.ts';
import { Link } from '../../router.tsx';
import './progress-tabs.css';

export type ProgressSection = 'overview' | 'history';

export function ProgressTabs({ current }: { current: ProgressSection }) {
  const items: { id: ProgressSection; to: string; label: string }[] = [
    { id: 'overview', to: '/progress', label: copy('progress.section.overview') },
    { id: 'history', to: '/progress/history', label: copy('progress.section.history') },
  ];
  return (
    <nav className="prog-tabs" aria-label={copy('progress.sections')} data-testid="progress-tabs">
      {items.map((i) => (
        <Link key={i.id} to={i.to} className="prog-tab" data-testid={`progress-tab-${i.id}`} {...(current === i.id ? { 'aria-current': 'page' as const } : {})}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
