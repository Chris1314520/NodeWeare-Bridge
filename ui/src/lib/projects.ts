/**
 * Projects (Codex-style sidebar tree): every coding conversation belongs to the folder it works in.
 * A worktree task counts under its repository, so a project collects in-place and isolated tasks alike.
 * Derived from the conversations — no separate store yet (names / icons / pinning arrive with v4.3).
 */
import type { Conversation } from '../types';

export interface Project {
  /** Normalised path, used as a stable key. */
  key: string;
  /** Folder as the user knows it. */
  path: string;
  /** Last path segment. */
  name: string;
  conversations: Conversation[];
  updatedAt: number;
}

export const projectKey = (path: string) => path.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;

/** The folder a conversation belongs to, or null for "this computer" conversations, old chats and groups. */
export function projectPathOf(conv: Conversation): string | null {
  const ws = conv.workspace;
  if (!ws || ws.computer) return null;
  return ws.isolated ? ws.root || ws.cwd : ws.cwd;
}

/** Groups task conversations by project, most recently active project first. */
export function groupProjects(conversations: Conversation[]): Project[] {
  const byKey = new Map<string, Project>();
  for (const conv of conversations) {
    const path = projectPathOf(conv);
    if (!path) continue;
    const key = projectKey(path);
    const hit = byKey.get(key) || { key, path, name: folderName(path), conversations: [], updatedAt: 0 };
    hit.conversations.push(conv);
    hit.updatedAt = Math.max(hit.updatedAt, conv.updatedAt);
    byKey.set(key, hit);
  }
  return [...byKey.values()]
    .map((p) => ({ ...p, conversations: p.conversations.sort((a, b) => b.updatedAt - a.updatedAt) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
