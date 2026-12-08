/**
 * Pop-up menu for occasional actions (pin, rename, export, delete…). The default trigger is a "…"
 * button; the sidebar passes its own trigger (a row) and opens the menu upward.
 */
import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { IconButton } from './primitives';

export interface MenuItem {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Small count on the right (e.g. approvals waiting). */
  badge?: number;
  /** Draws a divider above this item. */
  divider?: boolean;
}

/** Closes a pop-up on an outside click or Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

export function MoreMenu({
  items,
  label,
  trigger,
  placement = 'below',
  className = '',
}: {
  items: MenuItem[];
  label: string;
  trigger?: (p: { open: boolean; toggle: () => void }) => React.ReactNode;
  placement?: 'below' | 'above';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const toggle = () => setOpen((o) => !o);
  return (
    <div className={`menu-anchor ${className}`} ref={ref}>
      {trigger ? (
        trigger({ open, toggle })
      ) : (
        <IconButton label={label} aria-expanded={open} onClick={toggle}>
          <MoreHorizontal size={17} strokeWidth={1.75} />
        </IconButton>
      )}
      {open && (
        <div className={`menu ${placement === 'above' ? 'is-above' : ''}`} role="menu" aria-label={label}>
          {items.map((it) => (
            <React.Fragment key={it.label}>
              {it.divider && <div className="menu-divider" role="separator" />}
              <button
                type="button"
                role="menuitem"
                className={it.danger ? 'is-danger' : ''}
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
              >
                {it.icon}
                <span className="menu-label">{it.label}</span>
                {it.badge ? <span className="menu-badge">{it.badge > 99 ? '99+' : it.badge}</span> : null}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
