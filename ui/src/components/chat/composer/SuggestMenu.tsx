/** The "@" / "/" pop-up above the input: grouped rows, keyboard-driven (the input keeps focus). */
import React, { useEffect, useRef } from 'react';
import { AtSign, BookOpen, FileText, Slash, Sparkles, Zap } from 'lucide-react';
import { useStore } from '../../../state/store';
import { AgentMark } from '../../primitives';
import type { SuggestItem } from './useSuggestions';

const ICONS = { file: FileText, builtin: Zap, command: Slash, skill: Sparkles, prompt: BookOpen, member: AtSign } as const;

export function SuggestMenu({ items, picked, onPick, onHover, emptyText }: { items: SuggestItem[]; picked: number; onPick: (item: SuggestItem) => void; onHover: (i: number) => void; emptyText: string }) {
  const { t } = useStore();
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('.is-picked')?.scrollIntoView({ block: 'nearest' });
  }, [picked]);

  return (
    <div className="suggest-pop" role="dialog" aria-label={t.suggestHint}>
      {items.length === 0 ? (
        <p className="suggest-empty">{emptyText}</p>
      ) : (
        <ul ref={listRef} role="listbox">
          {items.map((it, i) => {
            const Icon = ICONS[it.icon];
            const head = i === 0 || items[i - 1].group !== it.group;
            return (
              <React.Fragment key={it.key}>
                {head && <li className="suggest-group" role="presentation">{it.group}</li>}
                <li role="option" aria-selected={i === picked}>
                  <button type="button" className={`suggest-row ${i === picked ? 'is-picked' : ''}`} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => onHover(i)} onClick={() => onPick(it)}>
                    <span className={`suggest-icon icon-${it.icon}`}>{it.member ? <AgentMark agent={it.member} size={18} /> : <Icon size={14} strokeWidth={1.9} />}</span>
                    <span className="suggest-label">{it.label}</span>
                    {it.detail && <span className="suggest-detail">{it.detail}</span>}
                  </button>
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      )}
      <footer className="suggest-foot">{t.suggestHint}</footer>
    </div>
  );
}
