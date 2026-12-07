/**
 * Lightweight Open-Source Account Login:
 * 1) 1-Click GitHub CLI Quick Sign-In (`gh api user`) — zero OAuth App secrets needed for developers!
 * 2) Optional GitHub OAuth Device Flow when `NWB_GITHUB_CLIENT_ID` is set.
 * 3) Local Guest Mode (works 100% offline with zero sign-in required).
 */
import { execFile } from 'node:child_process';
import { loadOrCreateProfile, updateProfileFields } from '../config.mjs';

function execGhJson(args) {
  return new Promise((resolveJson, rejectJson) => {
    execFile('gh', args, { timeout: 6000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return rejectJson(new Error(stderr?.trim() || err.message));
      try {
        resolveJson(JSON.parse(stdout));
      } catch {
        rejectJson(new Error('Invalid JSON from gh CLI.'));
      }
    });
  });
}

export function getAccount() {
  const profile = loadOrCreateProfile();
  return profile.account || null;
}

/**
 * Who signs a commit made from the app when git itself has no name/email configured:
 * the GitHub account (its no-reply address), else the local display name, else "NodeWeare".
 */
export function commitAuthor(account) {
  if (account?.provider === 'github-cli' && account.login) {
    return { name: account.name || account.login, email: `${account.login}@users.noreply.github.com` };
  }
  return { name: account?.name || 'NodeWeare', email: 'nodeweare@localhost' };
}

export async function signInWithGhCli() {
  const user = await execGhJson(['api', 'user']);
  const account = {
    provider: 'github-cli',
    login: user.login,
    name: user.name || user.login,
    avatarUrl: user.avatar_url || null,
    signedInAt: new Date().toISOString(),
  };
  updateProfileFields({ account });
  return account;
}

export function signInLocalProfile(displayName) {
  const clean = String(displayName || '').trim().slice(0, 40);
  if (!clean) throw new Error('Display name cannot be empty.');
  const account = {
    provider: 'local',
    login: clean,
    name: clean,
    avatarUrl: null,
    signedInAt: new Date().toISOString(),
  };
  updateProfileFields({ account });
  return account;
}

export async function startGithubDeviceFlow(clientId = process.env.NWB_GITHUB_CLIENT_ID || '') {
  if (!clientId) {
    throw new Error('NWB_GITHUB_CLIENT_ID not set. Use 1-Click GitHub CLI Sign-In or Local Profile instead.');
  }
  const res = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, scope: 'read:user' }),
  });
  if (!res.ok) throw new Error(`GitHub device flow HTTP ${res.status}`);
  return res.json();
}

export function signOutAccount() {
  updateProfileFields({ account: null });
  return { signedOut: true };
}
