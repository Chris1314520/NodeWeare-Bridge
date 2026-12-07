/** Role avatar: one of the iOS palette colours plus an optional emoji in place of the initial. */
import React from 'react';
import { Check } from 'lucide-react';
import { PERSONA_COLORS, PERSONA_GRADIENT } from '../../state/avatars';
import { useStore } from '../../state/store';
import type { Avatar } from '../../types';

const QUICK_EMOJI = ['🦉', '🦊', '🐱', '🤖', '🧠', '🛠️', '🔍', '✍️', '📐', '🧪'];

export function AvatarPicker({ value, onChange }: { value: Avatar; onChange: (next: Avatar) => void }) {
  const { t } = useStore();
  return (
    <div className="avatar-picker">
      <div className="swatches" role="radiogroup" aria-label={t.avatarLabel}>
        {PERSONA_COLORS.map((color) => {
          const [from, to] = PERSONA_GRADIENT[color];
          const on = value.color === color;
          return (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={color}
              className={`swatch ${on ? 'is-on' : ''}`}
              style={{ '--from': from, '--to': to } as React.CSSProperties}
              onClick={() => onChange({ ...value, color })}
            >
              {on && <Check size={12} strokeWidth={3} />}
            </button>
          );
        })}
      </div>
      <div className="emoji-row">
        {QUICK_EMOJI.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className={`emoji-pick ${value.emoji === emoji ? 'is-on' : ''}`}
            aria-pressed={value.emoji === emoji}
            onClick={() => onChange({ ...value, emoji: value.emoji === emoji ? '' : emoji })}
          >
            {emoji}
          </button>
        ))}
        <input
          className="input input-sm emoji-input"
          aria-label={t.emojiLabel}
          placeholder={t.emojiLabel}
          value={value.emoji}
          maxLength={16}
          onChange={(e) => onChange({ ...value, emoji: e.target.value })}
        />
      </div>
    </div>
  );
}
