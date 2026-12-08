/**
 * Branch, push and pull request controls for a git workspace (top of the Changes panel):
 * switch or create a branch, push the current one, open a PR with the user's own GitHub CLI.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, ExternalLink, GitBranch, GitPullRequest, Upload } from 'lucide-react';
import { api } from '../../../lib/api';
import { format } from '../../../lib/i18n';
import { useHostEvent } from '../../../lib/host-events';
import { useStore } from '../../../state/store';
import type { Conversation, GitInfo, PullRequest } from '../../../types';
import { useDismiss } from '../../MoreMenu';
import { Button } from '../../primitives';

function BranchMenu({ conv, git, onChanged }: { conv: Conversation; git: GitInfo; onChanged: (g: GitInfo) => void }) {
  const { t, actions } = useStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const ref = useDismiss(open, () => setOpen(false));
  const pick = async (branch: string, create = false) => {
    setOpen(false);
    try {
      const r = await api.switchBranch(conv.id, branch, create);
      onChanged(r.git);
      actions.toast(format(t.gitSwitched, { b: r.git.current || branch }));
    } catch (err) {
      actions.toast((err as Error).message, 'error');
    }
  };
  return (
    <div className="chip-anchor" ref={ref}>
      <button type="button" className={`chip ${open ? 'is-open' : ''}`} title={t.gitBranch} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <GitBranch size={13} strokeWidth={1.9} />
        <span className="chip-label mono">{git.current || '—'}</span>
        <ChevronDown size={12} strokeWidth={2} className="chip-caret" />
      </button>
      {open && (
        <div className="chip-menu is-wide" role="menu" aria-label={t.gitBranch}>
          <div className="chip-menu-title">{t.gitBranch}</div>
          {(git.branches || []).slice(0, 30).map((b) => (
            <button key={b} type="button" role="menuitemradio" aria-checked={b === git.current} className={b === git.current ? 'is-on' : ''} title={t.gitSwitch} onClick={() => b !== git.current && pick(b)}>
              <GitBranch size={13} strokeWidth={1.8} />
              <span className="chip-opt-text">
                <span className="mono">{b}</span>
              </span>
              {b === git.current ? <Check size={14} strokeWidth={2.2} /> : null}
            </button>
          ))}
          <form
            className="chip-custom"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) pick(name.trim(), true);
              setName('');
            }}
          >
            <input className="input input-sm mono" value={name} placeholder={t.gitNewBranch} aria-label={t.gitNewBranch} onChange={(e) => setName(e.target.value)} />
          </form>
        </div>
      )}
    </div>
  );
}

export function GitBar({ conv, busy }: { conv: Conversation; busy: boolean }) {
  const { t, actions } = useStore();
  const [git, setGit] = useState<GitInfo | null>(null);
  const [pr, setPr] = useState<PullRequest | null>(null);
  const [gh, setGh] = useState<{ installed: boolean; signedIn: boolean } | null>(null);
  const [pushing, setPushing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [prOpen, setPrOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [draft, setDraft] = useState(false);

  const load = useCallback(() => {
    api.branches(conv.id).then((r) => setGit(r.git)).catch(() => setGit(null));
    api.pullRequest(conv.id).then((r) => {
      setPr(r.pr);
      setGh(r.gh);
    }).catch(() => {});
  }, [conv.id]);
  useEffect(load, [load, busy]);
  useHostEvent(['workspace.changed'], (evt) => evt.conversationId === conv.id && load());

  if (!git?.isGit || !git.hasCommits) return null;

  const push = async () => {
    setPushing(true);
    try {
      const r = await api.push(conv.id);
      setGit(r.git);
      actions.toast(format(t.gitPushed, { remote: r.git.remote || 'origin' }));
    } catch (err) {
      actions.toast((err as Error).message, 'error');
    }
    setPushing(false);
  };
  const createPr = async () => {
    setCreating(true);
    try {
      const r = await api.createPullRequest(conv.id, { title: title.trim(), draft });
      setPr(r.pr);
      setPrOpen(false);
      setTitle('');
      actions.toast(format(t.gitPrCreated, { n: r.pr.number }));
      load();
    } catch (err) {
      actions.toast((err as Error).message, 'error');
    }
    setCreating(false);
  };

  const canPush = Boolean(git.remote) && (!git.upstream || (git.ahead || 0) > 0);
  const prHint = gh && !gh.installed ? t.gitNoGh : gh && !gh.signedIn ? t.gitNeedGh : '';
  return (
    <div className="git-bar">
      <div className="git-row">
        <BranchMenu conv={conv} git={git} onChanged={(g) => setGit(g)} />
        {(git.ahead || 0) > 0 && <span className="git-ahead">{format(t.gitAhead, { n: git.ahead || 0 })}</span>}
        <span className="git-spacer" />
        {git.remote ? (
          <Button size="sm" busy={pushing} disabled={busy || !canPush} onClick={push} title={!canPush ? '' : t.gitPush}>
            <Upload size={13} strokeWidth={1.9} />
            {t.gitPush}
          </Button>
        ) : (
          <span className="hint git-note">{t.gitNoRemote}</span>
        )}
        {pr && pr.state === 'OPEN' ? (
          <a className="btn btn-sm git-pr" href={pr.url} target="_blank" rel="noreferrer">
            <GitPullRequest size={13} strokeWidth={1.9} />
            {format(t.gitPrOpen, { n: pr.number })}
            <ExternalLink size={11} strokeWidth={1.9} />
          </a>
        ) : (
          git.remote && (
            <Button size="sm" variant={prOpen ? 'ghost' : 'quiet'} disabled={busy || Boolean(prHint)} title={prHint} onClick={() => setPrOpen(!prOpen)}>
              <GitPullRequest size={13} strokeWidth={1.9} />
              {t.gitCreatePr}
            </Button>
          )
        )}
      </div>
      {prHint && !pr && git.remote && <p className="hint git-note">{prHint}</p>}
      {prOpen && !prHint && (
        <form
          className="git-pr-form"
          onSubmit={(e) => {
            e.preventDefault();
            createPr();
          }}
        >
          <input className="input input-sm" value={title} maxLength={200} placeholder={t.gitPrTitlePh} aria-label={t.gitPrTitlePh} onChange={(e) => setTitle(e.target.value)} />
          <label className="git-draft">
            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
            {t.gitPrDraft}
          </label>
          <Button size="sm" variant="primary" busy={creating} type="submit">
            {t.gitCreatePr}
          </Button>
        </form>
      )}
    </div>
  );
}
