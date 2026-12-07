/**
 * iOS-style building blocks, matching the phone app (ios/NodeWeare): large titles, elevated grouped
 * cards (ElevatedCard), coloured icon badges, inset-divided rows, segmented controls and stat tiles.
 */
import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronRight, Search, X } from 'lucide-react';

/** Icon badge colours from the iOS palette (white glyph on a solid rounded square). */
export const BADGE = {
  blue: '#1b4ed8',
  purple: '#7357eb',
  green: '#248c54',
  orange: '#d97706',
  red: '#c10007',
  teal: '#14837b',
  indigo: '#4f46e5',
  pink: '#d6336c',
  gray: '#7a7a85',
  slate: '#3f4a5a',
} as const;
export type BadgeColor = keyof typeof BADGE;

export function IconBadge({ icon: Icon, color = 'blue', size = 30 }: { icon: LucideIcon; color?: BadgeColor; size?: number }) {
  return (
    <span className="ios-badge" style={{ '--badge': BADGE[color], '--size': `${size}px` } as React.CSSProperties} aria-hidden>
      <Icon size={Math.round(size * 0.53)} strokeWidth={2.1} />
    </span>
  );
}

/** Page header: large bold title, a quiet subtitle, optional count pill and trailing controls. */
export function LargeTitle({ title, sub, count, trailing }: { title: string; sub?: React.ReactNode; count?: number; trailing?: React.ReactNode }) {
  return (
    <header className="ios-title">
      <div className="ios-title-text">
        <h1>
          {title}
          {count ? <span className="ios-count">{count}</span> : null}
        </h1>
        {sub ? <p>{sub}</p> : null}
      </div>
      {trailing ? <div className="ios-title-tools">{trailing}</div> : null}
    </header>
  );
}

/** ElevatedCard: surface, hairline border, soft shadow, 22px continuous-ish corners. */
export function Card({ children, flush = false, className = '', ...rest }: React.HTMLAttributes<HTMLElement> & { flush?: boolean }) {
  return (
    <section className={`ios-card ${flush ? 'is-flush' : ''} ${className}`} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({ icon, title, trailing, hint }: { icon?: LucideIcon; title: string; trailing?: React.ReactNode; hint?: string }) {
  const Icon = icon;
  return (
    <div className="ios-card-head">
      <h2>
        {Icon ? <Icon size={17} strokeWidth={2} /> : null}
        {title}
      </h2>
      {trailing}
      {hint ? <p className="ios-card-hint">{hint}</p> : null}
    </div>
  );
}

/** Small uppercase-free group caption above a card, like iOS grouped lists. */
export function GroupLabel({ children, trailing }: { children: React.ReactNode; trailing?: React.ReactNode }) {
  return (
    <div className="ios-group-label">
      <span>{children}</span>
      {trailing}
    </div>
  );
}

/**
 * One row inside a flush card: badge, title + hint, and a trailing control.
 * With `onClick` (and no control) the whole row is a button with a chevron.
 */
export function Row({
  icon,
  color,
  title,
  hint,
  children,
  onClick,
  danger = false,
  value,
  disabled = false,
  id,
}: {
  icon?: LucideIcon;
  color?: BadgeColor;
  title: React.ReactNode;
  hint?: React.ReactNode;
  children?: React.ReactNode;
  onClick?: () => void;
  danger?: boolean;
  value?: React.ReactNode;
  disabled?: boolean;
  id?: string;
}) {
  const body = (
    <>
      {icon ? <IconBadge icon={icon} color={color} /> : null}
      <span className="ios-row-text">
        <span className={`ios-row-title ${danger ? 'is-danger' : ''}`}>{title}</span>
        {hint ? <span className="ios-row-hint">{hint}</span> : null}
      </span>
      {value !== undefined ? <span className="ios-row-value">{value}</span> : null}
      {children ? <span className="ios-row-control">{children}</span> : null}
      {onClick && !children ? <ChevronRight size={15} strokeWidth={2} className="ios-chevron" /> : null}
    </>
  );
  if (onClick && !children) {
    return (
      <button type="button" id={id} className={`ios-row is-button ${icon ? 'has-icon' : ''}`} onClick={onClick} disabled={disabled}>
        {body}
      </button>
    );
  }
  return (
    <div id={id} className={`ios-row ${icon ? 'has-icon' : ''} ${disabled ? 'is-disabled' : ''}`}>
      {body}
    </div>
  );
}

/** Segmented control with a sliding thumb (the iOS LiquidGlassSegmentedControl, flattened). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = 'md',
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
  label: string;
  size?: 'sm' | 'md';
}) {
  const idx = Math.max(0, options.findIndex(([k]) => k === value));
  return (
    <div className={`segmented ios-seg is-${size}`} role="radiogroup" aria-label={label} style={{ '--idx': idx, '--n': options.length } as React.CSSProperties}>
      <span className="segmented-thumb" aria-hidden />
      {options.map(([k, text]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => value !== k && onChange(k)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function StatTile({ label, value, tone = 'ink', icon: Icon }: { label: string; value: React.ReactNode; tone?: 'ink' | 'accent' | 'ok' | 'redline'; icon?: LucideIcon }) {
  return (
    <div className={`ios-stat tone-${tone}`}>
      <span className="ios-stat-label">
        {Icon ? <Icon size={13} strokeWidth={2} /> : null}
        {label}
      </span>
      <span className="ios-stat-value">{value}</span>
    </div>
  );
}

export function Pill({ tone = 'muted', children }: { tone?: 'muted' | 'accent' | 'ok' | 'warn' | 'redline'; children: React.ReactNode }) {
  return <span className={`ios-pill tone-${tone}`}>{children}</span>;
}

export function SearchField({ value, onChange, placeholder, id }: { value: string; onChange: (v: string) => void; placeholder: string; id?: string }) {
  return (
    <label className="ios-search">
      <Search size={15} strokeWidth={1.9} />
      <input id={id} type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
      {value ? (
        <button type="button" onClick={() => onChange('')} aria-label="Clear">
          <X size={13} strokeWidth={2.2} />
        </button>
      ) : null}
    </label>
  );
}

export function EmptyState({ icon: Icon, title, hint, action }: { icon: LucideIcon; title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="ios-empty">
      <span className="ios-empty-icon">
        <Icon size={30} strokeWidth={1.7} />
      </span>
      <h3>{title}</h3>
      {hint ? <p>{hint}</p> : null}
      {action}
    </div>
  );
}

/** A scrolling single-column page (Devices, Activity, Me) with the iOS reading width. */
export function PageScroll({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="ios-page">
      <div className={`ios-page-inner ${wide ? 'is-wide' : ''}`}>{children}</div>
    </div>
  );
}
