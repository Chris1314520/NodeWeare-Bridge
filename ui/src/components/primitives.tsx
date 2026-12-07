/** Small shared controls. One vocabulary everywhere: same button shapes, same focus ring. */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { AgentInfo, Avatar, ConversationMember } from '../types';
import { PERSONA_GRADIENT, useAvatars } from '../state/avatars';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'quiet' | 'danger' | 'ok';
  size?: 'sm' | 'md';
  busy?: boolean;
};

export function Button({ variant = 'ghost', size = 'md', busy = false, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`btn btn-${variant} btn-${size} ${busy ? 'is-busy' : ''} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({ label, className = '', children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
}

/** Provider gradients, following the iOS AgentAvatarView (top-left -> bottom-right). */
const PROVIDER_GRADIENT: Record<string, [string, string]> = {
  claude: ['#de8a68', '#b8643f'],
  codex: ['#55555f', '#2a2a30'],
  gemini: ['#4f7df5', '#2b4fd8'],
  cursor: ['#6b6b75', '#3d3d44'],
  pi: ['#8b6fd6', '#6a4fb3'],
  opencode: ['#3a8f88', '#2e6f6a'],
  ollama: ['#249e8c', '#147078'],
  'openai-compat': ['#2e5ceb', '#5c40e0'],
  simulator: ['#8a857b', '#625e56'],
};
const DEFAULT_GRADIENT: [string, string] = ['#2963eb', '#1a42c7'];

/**
 * Agent avatar: rounded gradient tile with the agent's initial, like the iOS app.
 * Roles use their own colour and emoji (looked up by ref, so every chat follows edits).
 * `status` adds the corner dot (green online, orange working); remote agents get a notch.
 * `optional` avatars hide when Settings -> Appearance -> "Show agent icons" is off.
 */
export function AgentMark({
  agent,
  size = 28,
  status = null,
  optional = false,
}: {
  agent: Pick<AgentInfo | ConversationMember, 'provider' | 'name' | 'origin'> & { ref?: string; persona?: { avatar: Avatar } };
  size?: number;
  status?: 'online' | 'busy' | null;
  optional?: boolean;
}) {
  const avatars = useAvatars();
  const avatar = agent.persona?.avatar || (agent.ref ? avatars[agent.ref] : undefined);
  const [from, to] = avatar ? PERSONA_GRADIENT[avatar.color] || DEFAULT_GRADIENT : PROVIDER_GRADIENT[agent.provider] || DEFAULT_GRADIENT;
  const letter = (agent.name || '?').replace(/[^A-Za-z0-9一-龥]/g, '').slice(0, 1).toUpperCase() || '?';
  return (
    <span
      className={`agent-mark ${agent.origin === 'remote' ? 'is-remote' : ''} ${optional ? 'is-optional' : ''} ${avatar?.emoji ? 'has-emoji' : ''}`}
      style={{ '--from': from, '--to': to, '--size': `${size}px` } as React.CSSProperties}
      aria-hidden
    >
      {avatar?.emoji || letter}
      {status ? <span className={`agent-dot is-${status}`} /> : null}
    </span>
  );
}

export function Dialog({ open, onClose, title, children, footer, width = 460 }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('input, textarea, select, button.btn-primary')?.focus());
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} ref={panelRef} style={{ width }}>
        <header className="dialog-head">
          <h2>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}
