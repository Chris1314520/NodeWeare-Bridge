/** Small shared controls. One vocabulary everywhere: same button shapes, same focus ring. */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { AgentInfo, ConversationMember } from '../types';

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

const PROVIDER_TINT: Record<string, string> = {
  claude: '#B8643F',
  codex: '#7A7A85', // neutral: readable on both light and dark canvases
  gemini: '#2B4FD8',
  cursor: '#8A8A94',
  pi: '#6A4FB3',
  opencode: '#2E6F6A',
  ollama: '#8A857B',
  'openai-compat': '#2E7A4E',
  simulator: '#8A857B',
};

/** Monogram tile for an agent; remote agents get a small corner notch. */
export function AgentMark({ agent, size = 28 }: { agent: Pick<AgentInfo | ConversationMember, 'provider' | 'name' | 'origin'>; size?: number }) {
  const tint = PROVIDER_TINT[agent.provider] || '#5F5B53';
  const letter = (agent.name || '?').replace(/[^A-Za-z0-9一-龥]/g, '').slice(0, 1).toUpperCase() || '?';
  return (
    <span className={`agent-mark ${agent.origin === 'remote' ? 'is-remote' : ''}`} style={{ '--tint': tint, '--size': `${size}px` } as React.CSSProperties} aria-hidden>
      {letter}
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
