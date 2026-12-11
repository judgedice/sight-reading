/**
 * Settings > Advanced: tools for the people who build and test the app, kept out of the main sections. For now, the
 * Message dictionary: every verdict message the results screen can show, with the condition that chooses it (the table
 * and its test live in `screens/results/messages.ts`).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { copy, type CopyKey } from '../../../ui/copy/copy.ts';
import { Button } from '../../../ui/components/form/index.ts';
import { MESSAGE_GROUPS, messageDictionary, type DictionaryRow, type MessageGroup } from '../results/messages.ts';
import { Group, Row, Section } from './Section.tsx';
import { useNavigate } from '../../router.tsx';
import { useSettingsServices } from './context.ts';

const GROUP_TITLE: Record<MessageGroup, CopyKey> = {
  headline: 'settings.advanced.group.headline',
  note: 'settings.advanced.group.note',
  confidence: 'settings.advanced.group.confidence',
  banner: 'settings.advanced.group.banner',
  offer: 'settings.advanced.group.offer',
  tip: 'settings.advanced.group.tip',
};

function Entry({ row }: { row: DictionaryRow }) {
  return (
    <li className="set-msg" data-testid="dictionary-entry" data-key={row.key}>
      <p className="set-msg-text">{row.text}</p>
      <p className="set-msg-when">
        <span className="set-msg-label">{copy('settings.advanced.when')}</span> {row.when}
      </p>
      <p className="set-msg-key">
        <span className="set-msg-label">{copy('settings.advanced.key')}</span> <code>{row.key}</code>
      </p>
    </li>
  );
}

/** The dictionary: one block per group; the tips (the long list) fold away. */
export function MessageDictionary() {
  const { configs } = useSettingsServices();
  const rows = useMemo(() => messageDictionary(configs), [configs]);
  return (
    <div className="set-dict" data-testid="message-dictionary">
      {MESSAGE_GROUPS.map((g) => {
        const list = rows.filter((r) => r.group === g);
        const title = copy(GROUP_TITLE[g]);
        const entries = (
          <ul className="set-msg-list">
            {list.map((r) => (
              <Entry key={r.key} row={r} />
            ))}
          </ul>
        );
        return g === 'tip' ? (
          <details key={g} className="set-dict-group" data-group={g}>
            <summary className="set-summary">{`${title} (${list.length})`}</summary>
            {entries}
          </details>
        ) : (
          <section key={g} className="set-dict-group" data-group={g} aria-label={title}>
            <h3 className="set-dict-title">{`${title} (${list.length})`}</h3>
            {entries}
          </section>
        );
      })}
    </div>
  );
}

export function AdvancedSection() {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const s = useSettingsServices();
  const navigate = useNavigate();
  const runSetup = (): void => {
    const next = { ...s.settings.get(), onboardingDone: false };
    s.settings.set(next);
    void s.repos.settings.put(next).catch(() => undefined);
    navigate('/welcome');
  };
  // Showing the dictionary brings its row to the top of the window: on a short screen the list starts below the fold, and
  // pressing Show would otherwise change nothing the player can see (round 4).
  useEffect(() => {
    if (open) anchor.current?.scrollIntoView?.({ block: 'start' });
  }, [open]);
  return (
    <Section id="advanced" title={copy('settings.section.advanced')}>
      <Group>
        <p className="set-hint">{copy('settings.advanced.lead')}</p>
        <div ref={anchor} className="set-dict-anchor">
          <Row label={copy('settings.advanced.dictionary')} hint={copy('settings.advanced.dictionary.hint')} inline>
            <Button
              label={copy(open ? 'settings.advanced.hide' : 'settings.advanced.show')}
              variant="secondary"
              size="compact"
              aria-expanded={open}
              aria-controls={panel}
              onClick={() => setOpen(!open)}
            />
          </Row>
        </div>
        <Row label={copy('settings.advanced.setup')} hint={copy('settings.advanced.setup.hint')} inline>
          <Button label={copy('settings.advanced.setup.run')} variant="secondary" size="compact" onClick={runSetup} />
        </Row>
      </Group>
      <div id={panel}>{open ? <MessageDictionary /> : null}</div>
    </Section>
  );
}
