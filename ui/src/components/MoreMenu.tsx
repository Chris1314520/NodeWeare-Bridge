/**
 * Pop-up menus for occasional actions (pin, rename, export, delete…).
 * - MoreMenu: anchored to a trigger ("…" by default; the sidebar passes its own row).
 * - ContextMenu: opened where the object is (right-click / Shift+F10 on a sidebar conversation).
 * Both share MenuList: arrow keys / Home / End move, Enter runs, Esc or an outside click closes.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
export function useDismiss<T extends HTMLElement = HTMLDivElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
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

/** The menu body. Focus starts on the first enabled item so the keyboard can take over at once. */
function MenuList({ items, label, onDone, className = '', style }: {
  items: MenuItem[];
  label: string;
  onDone: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const enabled = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])];
  useEffect(() => {
    enabled()[0]?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = enabled();
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = { ArrowDown: at + 1, ArrowUp: at - 1 + list.length, Home: 0, End: list.length - 1 }[e.key];
    if (go !== undefined) {
      e.preventDefault();
      list[go % list.length].focus();
    } else if (e.key === 'Tab') {
      onDone();
    }
  };
  return (
    <div ref={ref} className={`menu ${className}`} style={style} role="menu" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((it) => (
        <React.Fragment key={it.label}>
          {it.divider && <div className="menu-divider" role="separator" />}
          <button
            type="button"
            role="menuitem"
            className={it.danger ? 'is-danger' : ''}
            disabled={it.disabled}
            onClick={() => {
              onDone();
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
  );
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
      {open && <MenuList items={items} label={label} className={placement === 'above' ? 'is-above' : ''} onDone={() => setOpen(false)} />}
    </div>
  );
}

/** A menu at a point (the pointer, or the object's corner for Shift+F10), kept inside the window. */
export function ContextMenu({ at, items, label, onClose }: {
  at: { x: number; y: number } | null;
  items: MenuItem[];
  label: string;
  onClose: () => void;
}) {
  const ref = useDismiss(Boolean(at), onClose);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const el = ref.current?.firstElementChild as HTMLElement | null;
    if (!at || !el) return setPos(at);
    const { width, height } = el.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, innerWidth - width - 8)), y: Math.max(8, Math.min(at.y, innerHeight - height - 8)) });
  }, [at, ref]);
  if (!at) return null;
  return createPortal(
    <div ref={ref}>
      <MenuList items={items} label={label} className="is-context" style={{ left: pos?.x ?? at.x, top: pos?.y ?? at.y }} onDone={onClose} />
    </div>,
    document.body,
  );
}
