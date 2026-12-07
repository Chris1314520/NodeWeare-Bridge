/**
 * Role avatars by agent ref. Conversations store members as plain {ref, name, provider}, so avatars are
 * looked up live here — renaming a role's emoji or colour updates every chat at once.
 */
import { createContext, useContext } from 'react';
import type { AgentInfo, Avatar } from '../types';

export const AvatarContext = createContext<Record<string, Avatar>>({});

export const useAvatars = () => useContext(AvatarContext);

export function avatarMap(agents: AgentInfo[]): Record<string, Avatar> {
  const map: Record<string, Avatar> = {};
  for (const a of agents) if (a.persona?.avatar) map[a.ref] = a.persona.avatar;
  return map;
}

/** Gradient per role colour (top-left -> bottom-right), in the same family as the provider gradients. */
export const PERSONA_GRADIENT: Record<Avatar['color'], [string, string]> = {
  blue: ['#3b82f6', '#1d4ed8'],
  indigo: ['#6366f1', '#4338ca'],
  purple: ['#a855f7', '#7e22ce'],
  pink: ['#ec4899', '#be185d'],
  red: ['#ef4444', '#b91c1c'],
  orange: ['#f59e0b', '#c2410c'],
  green: ['#22c55e', '#15803d'],
  teal: ['#14b8a6', '#0f766e'],
  gray: ['#8a8a94', '#4b4b55'],
};

export const PERSONA_COLORS = Object.keys(PERSONA_GRADIENT) as Avatar['color'][];
