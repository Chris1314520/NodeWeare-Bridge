/** A composer toolbar chip that opens a small menu upward (T3 Code's model / effort / permission pickers). */
import React, { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Check, ChevronDown } from 'lucide-react';

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export function ChipMenu<T extends string>({
  icon: Icon,
  label,
  value,
  options,
  onPick,
  title,
  footer,
  disabled = false,
}: {
  icon?: LucideIcon;
  label: string;
  value: T;
  options: ChipOption<T>[];
  onPick: (v: T) => void;
  title: string;
  footer?: (close: () => void) => React.ReactNode;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="chip-anchor" ref={ref}>
      <button type="button" className={`chip ${open ? 'is-open' : ''}`} title={title} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        {Icon ? <Icon size={13} strokeWidth={1.9} /> : null}
        <span className="chip-label">{label}</span>
        <ChevronDown size={12} strokeWidth={2} className="chip-caret" />
      </button>
      {open && (
        <div className="chip-menu" role="menu" aria-label={title}>
          <div className="chip-menu-title">{title}</div>
          {options.map((o) => (
            <button
              key={o.value || '_default'}
              type="button"
              role="menuitemradio"
              aria-checked={o.value === value}
              className={o.value === value ? 'is-on' : ''}
              onClick={() => {
                setOpen(false);
                if (o.value !== value) onPick(o.value);
              }}
            >
              <span className="chip-opt-text">
                <span>{o.label}</span>
                {o.hint ? <small>{o.hint}</small> : null}
              </span>
              {o.value === value ? <Check size={14} strokeWidth={2.2} /> : null}
            </button>
          ))}
          {footer ? footer(() => setOpen(false)) : null}
        </div>
      )}
    </div>
  );
}

/** Read-only chip (agent, folder / branch). */
export function InfoChip({ icon: Icon, label, title }: { icon?: LucideIcon; label: string; title?: string }) {
  return (
    <span className="chip is-static" title={title || label}>
      {Icon ? <Icon size={13} strokeWidth={1.9} /> : null}
      <span className="chip-label">{label}</span>
    </span>
  );
}
