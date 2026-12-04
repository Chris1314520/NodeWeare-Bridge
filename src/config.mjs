/**
 * Local profile persistence for room credentials & relay URL.
 * Stored under ~/.nodeweare-bridge/profile.json (or NWB_DATA_DIR override).
 */
import os from 'node:os';
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  generateRoomId,
  generateSecretKey,
  generateDeviceId,
  generatePairingPin,
  keyFingerprint,
} from './crypto.mjs';

export function getDataDir() {
  return process.env.NWB_DATA_DIR || join(os.homedir(), '.nodeweare-bridge');
}

export function getProfilePath() {
  return join(getDataDir(), 'profile.json');
}

export function getProvidersPath() {
  return join(getDataDir(), 'providers.json');
}

export function getLedgerPath(agentId = 'default') {
  const safe = String(agentId).replace(/[^A-Za-z0-9._-]/g, '_');
  return join(getDataDir(), `ledger-${safe}.sqlite3`);
}

export function loadOrCreateProfile({ reset = false, relayWsUrl = null } = {}) {
  const dir = getDataDir();
  const file = getProfilePath();
  mkdirSync(dir, { recursive: true });

  if (!reset && existsSync(file)) {
    const existing = JSON.parse(readFileSync(file, 'utf8'));
    let dirty = false;
    if (!existing.deviceId) {
      existing.deviceId = generateDeviceId(existing.roomId);
      dirty = true;
    }
    if (!existing.hostName) {
      existing.hostName = os.hostname();
      dirty = true;
    }
    if (!existing.pairingPin) {
      existing.pairingPin = generatePairingPin();
      dirty = true;
    }
    if (relayWsUrl && existing.relayWsUrl !== relayWsUrl) {
      existing.relayWsUrl = relayWsUrl;
      dirty = true;
    }
    if (dirty) {
      writeFileSync(file, JSON.stringify(existing, null, 2), { mode: 0o600 });
    }
    return existing;
  }

  const keyB64 = generateSecretKey();
  const roomId = generateRoomId();
  const profile = {
    deviceId: generateDeviceId(roomId),
    hostName: os.hostname(),
    pairingPin: generatePairingPin(),
    roomId,
    keyB64,
    fingerprint: keyFingerprint(keyB64),
    relayWsUrl: relayWsUrl || 'ws://127.0.0.1:8780',
    awayMode: false,
    account: null,
    sharedAgents: [],
    createdAt: new Date().toISOString(),
  };
  writeFileSync(file, JSON.stringify(profile, null, 2), { mode: 0o600 });
  return profile;
}

export function saveProfile(profile) {
  const dir = getDataDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(getProfilePath(), JSON.stringify(profile, null, 2), { mode: 0o600 });
}

export function updateProfileFields(patch) {
  const current = loadOrCreateProfile();
  const next = { ...current, ...patch };
  saveProfile(next);
  return next;
}
