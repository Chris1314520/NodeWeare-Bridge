/**
 * Settings take over the window, as in Claude Code / Codex: a back button and the section index on the
 * left (grouped like T3 Code), the chosen section's rows on the right. Typing in search shows matching
 * rows from every section at once.
 */
import React, { useState } from 'react';
import { ArrowLeft, RotateCcw, Search } from 'lucide-react';
import { useStore } from '../../state/store';
import { EmptyState, GroupLabel, IconBadge, LargeTitle, PageScroll, SearchField, Card } from '../../components/ios';
import { Button } from '../../components/primitives';
import { useSections, type Section, type SectionId } from './sections';

function SectionBody({ section, searching }: { section: Section; searching: boolean }) {
  return (
    <>
      {section.items.length > 0 && (
        <Card flush className="settings-card">
          {section.items.map((it) => (
            <React.Fragment key={it.key}>{it.node}</React.Fragment>
          ))}
        </Card>
      )}
      {!searching && section.extra}
    </>
  );
}

export function SettingsPage({ onBack }: { onBack: () => void }) {
  const { t, actions } = useStore();
  const sections = useSections();
  const [current, setCurrent] = useState<SectionId>(() => (sessionStorage.getItem('nw_settings_section') as SectionId) || 'general');
  const [query, setQuery] = useState('');
  const pick = (id: SectionId) => {
    sessionStorage.setItem('nw_settings_section', id);
    setCurrent(id);
    setQuery('');
  };
  const q = query.trim().toLocaleLowerCase();
  const matches = q
    ? sections
        .map((s) => ({ ...s, items: s.items.filter((it) => `${it.title} ${it.hint || ''} ${s.title}`.toLocaleLowerCase().includes(q)) }))
        .filter((s) => s.items.length > 0)
    : [];
  const section = sections.find((s) => s.id === current) || sections[0];

  return (
    <div className="split">
      <aside className="list-pane">
        <div className="list-pane-head">
          <button type="button" className="settings-back" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={2} />
            {t.sbBack}
          </button>
          <LargeTitle title={t.navSettings} sub={t.settingsSub} />
          <SearchField id="page-search" value={query} onChange={setQuery} placeholder={t.searchSettingsPh} />
        </div>
        <div className="list-pane-body">
          <div className="list-card section-index">
            {sections.map((s) => (
              <button key={s.id} type="button" className={`index-row ${!q && s.id === section.id ? 'is-active' : ''}`} aria-current={!q && s.id === section.id ? 'true' : undefined} onClick={() => pick(s.id)}>
                <IconBadge icon={s.icon} color={s.color} size={26} />
                <span>{s.title}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>
      <main className="main-pane">
        <div className="focus-swap" key={q ? 'search' : section.id}>
          <PageScroll>
            {q ? (
              matches.length ? (
                matches.map((s) => (
                  <div key={s.id} className="settings-group">
                    <GroupLabel>{s.title}</GroupLabel>
                    <SectionBody section={s} searching />
                  </div>
                ))
              ) : (
                <EmptyState icon={Search} title={t.noMatches} />
              )
            ) : (
              <>
                <LargeTitle
                  title={section.title}
                  trailing={
                    section.resetScope ? (
                      <Button size="sm" variant="quiet" onClick={() => actions.resetSettings(section.resetScope!)}>
                        <RotateCcw size={13} strokeWidth={1.9} />
                        {t.resetSection}
                      </Button>
                    ) : null
                  }
                />
                <SectionBody section={section} searching={false} />
              </>
            )}
          </PageScroll>
        </div>
      </main>
    </div>
  );
}
