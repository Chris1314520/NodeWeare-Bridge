/** Setting rows bound to one settings key each: switch, segmented choice, text field, stepper. */
import React, { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { FolderOpen, Minus, Plus } from 'lucide-react';
import { nativeFolderPicker, useStore } from '../../state/store';
import type { SettingKey, Settings } from '../../types';
import { Row, Segmented, type BadgeColor } from '../../components/ios';
import { IconButton, Switch } from '../../components/primitives';

type KeysOf<V> = { [K in SettingKey]: Settings[K] extends V ? K : never }[SettingKey];

interface Base {
  icon?: LucideIcon;
  color?: BadgeColor;
  title: string;
  hint?: React.ReactNode;
}

export function BoolSetting({ k, ...row }: Base & { k: KeysOf<boolean> }) {
  const { settings, actions } = useStore();
  return (
    <Row {...row}>
      <Switch label={row.title} checked={Boolean(settings[k])} onChange={(v) => actions.patchSettings({ [k]: v } as Partial<Settings>)} />
    </Row>
  );
}

export function ChoiceSetting<K extends SettingKey>({ k, options, ...row }: Base & { k: K; options: Array<[Settings[K] & string, string]> }) {
  const { settings, actions } = useStore();
  return (
    <Row {...row}>
      <Segmented<Settings[K] & string> size="sm" label={row.title} value={settings[k] as Settings[K] & string} options={options} onChange={(v) => actions.patchSettings({ [k]: v } as Partial<Settings>)} />
    </Row>
  );
}

/** Dropdown variant for longer option lists (default agent, effort). */
export function SelectSetting<K extends SettingKey>({ k, options, ...row }: Base & { k: K; options: Array<[string, string]> }) {
  const { settings, actions } = useStore();
  return (
    <Row {...row}>
      <select className="input input-sm select-setting" aria-label={row.title} value={String(settings[k])} onChange={(e) => actions.patchSettings({ [k]: e.target.value } as Partial<Settings>)}>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** Text saved on Enter or when the field loses focus; `folder` adds a Browse button. */
export function TextSetting({ k, placeholder, folder = false, mono = true, ...row }: Base & { k: KeysOf<string>; placeholder?: string; folder?: boolean; mono?: boolean }) {
  const { settings, actions } = useStore();
  const saved = String(settings[k] ?? '');
  const [value, setValue] = useState(saved);
  useEffect(() => setValue(saved), [saved]);
  const picker = folder ? nativeFolderPicker() : null;
  const commit = (next = value) => {
    if (next.trim() !== saved) actions.patchSettings({ [k]: next.trim() } as Partial<Settings>).then((ok) => !ok && setValue(saved));
  };
  return (
    <Row {...row}>
      <span className="text-setting">
        <input
          className={`input input-sm ${mono ? 'mono' : ''}`}
          aria-label={row.title}
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setValue(saved);
          }}
        />
        {picker && (
          <IconButton
            label={row.title}
            onClick={async () => {
              const p = await picker();
              if (p) {
                setValue(p);
                commit(p);
              }
            }}
          >
            <FolderOpen size={14} strokeWidth={1.8} />
          </IconButton>
        )}
      </span>
    </Row>
  );
}

export function StepperSetting({ k, min, max, render, ...row }: Base & { k: KeysOf<number>; min: number; max: number; render: (n: number) => string }) {
  const { settings, actions } = useStore();
  const n = Number(settings[k]);
  const set = (v: number) => actions.patchSettings({ [k]: Math.max(min, Math.min(max, v)) } as Partial<Settings>);
  return (
    <Row {...row}>
      <span className="stepper">
        <IconButton label="−" disabled={n <= min} onClick={() => set(n - 1)}>
          <Minus size={14} strokeWidth={2.2} />
        </IconButton>
        <span className="stepper-value">{render(n)}</span>
        <IconButton label="+" disabled={n >= max} onClick={() => set(n + 1)}>
          <Plus size={14} strokeWidth={2.2} />
        </IconButton>
      </span>
    </Row>
  );
}
