/**
 * Pure WebCrypto-compatible Quota & Redeem-Code Ledger logic.
 * Shared across Cloudflare Durable Objects (SQLite) and offline Node unit tests.
 */

export interface PlanSpec {
  sku: string;
  name: string;
  nameZh: string;
  creditsDelta: number;
  proDays: number;
}

export const CLOUD_PLANS: Record<string, PlanSpec> = {
  PACK5K: {
    sku: 'PACK5K',
    name: 'Early Bird 5,000-Task Pack (25,000 Encrypted Frames · Never Expires)',
    nameZh: '早鸟 5,000 次跨机任务包（25,000 条加密帧 · 永不过期）',
    creditsDelta: 25_000,
    proDays: 0,
  },
  PRO30D: {
    sku: 'PRO30D',
    name: 'Pro Monthly (30 Days Unlimited E2EE Relay)',
    nameZh: 'Pro 月卡（30 天不限次公网加密中继）',
    creditsDelta: 0,
    proDays: 30,
  },
  PRO365D: {
    sku: 'PRO365D',
    name: 'Pro Annual (365 Days Unlimited E2EE Relay)',
    nameZh: 'Pro 年卡（365 天不限次公网加密中继）',
    creditsDelta: 0,
    proDays: 365,
  },
  TEAM30D: {
    sku: 'TEAM30D',
    name: 'Team Monthly (30 Days Multi-Operator Relay)',
    nameZh: 'Team 团队月卡（30 天多成员共享池）',
    creditsDelta: 0,
    proDays: 30,
  },
};

export interface QuotaState {
  monthKey: string;
  freeUsed: number;
  packCredits: number;
  proUntil: number;
}

export function currentMonthKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function normalizeQuota(state: QuotaState | null, nowMs = Date.now()): QuotaState {
  const mk = currentMonthKey(nowMs);
  if (!state) {
    return { monthKey: mk, freeUsed: 0, packCredits: 0, proUntil: 0 };
  }
  if (state.monthKey !== mk) {
    return { ...state, monthKey: mk, freeUsed: 0 };
  }
  return { ...state };
}

/**
 * Deducts 1 encrypted relay message. Order of precedence:
 * 1) Active Pro subscription -> unlimited (0 credits consumed)
 * 2) Free monthly allowance -> freeUsed++
 * 3) Non-expiring Pack credits -> packCredits--
 * 4) Otherwise -> rejected (quota exceeded)
 */
export function consumeRelayCredit(
  rawState: QuotaState | null,
  freeMonthlyLimit = 1000,
  nowMs = Date.now(),
): { allowed: boolean; next: QuotaState; bucket: 'pro' | 'free' | 'pack' | 'exhausted' } {
  const next = normalizeQuota(rawState, nowMs);
  if (next.proUntil > nowMs) {
    return { allowed: true, next, bucket: 'pro' };
  }
  if (next.freeUsed < freeMonthlyLimit) {
    next.freeUsed += 1;
    return { allowed: true, next, bucket: 'free' };
  }
  if (next.packCredits > 0) {
    next.packCredits -= 1;
    return { allowed: true, next, bucket: 'pack' };
  }
  return { allowed: false, next, bucket: 'exhausted' };
}

export function applyPlanToQuota(rawState: QuotaState | null, plan: PlanSpec, nowMs = Date.now()): QuotaState {
  const next = normalizeQuota(rawState, nowMs);
  next.packCredits += plan.creditsDelta;
  if (plan.proDays > 0) {
    const base = Math.max(nowMs, next.proUntil);
    next.proUntil = base + plan.proDays * 86_400_000;
  }
  return next;
}

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return Array.from(sig)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyCloudRedeemCode(
  rawCode: string,
  secret: string,
): Promise<{ valid: true; code: string; plan: PlanSpec } | { valid: false; reason: string }> {
  if (!rawCode || !secret || secret.length < 16) {
    return { valid: false, reason: 'Invalid code or relay secret not configured.' };
  }
  const normalized = rawCode.trim().toUpperCase();
  const parts = normalized.split('-');
  if (parts.length !== 4 || parts[0] !== 'NWB') {
    return { valid: false, reason: 'Malformed code format.' };
  }
  const [, sku, nonce, providedSig] = parts;
  const plan = CLOUD_PLANS[sku];
  if (!plan) return { valid: false, reason: `Unknown SKU: ${sku}` };
  if (!/^[0-9A-F]{8}$/.test(nonce) || !/^[0-9A-F]{12}$/.test(providedSig)) {
    return { valid: false, reason: 'Invalid nonce or signature format.' };
  }
  const expected = (await hmacHex(secret, `NWB:v1:${sku}:${nonce}`)).slice(0, 12).toUpperCase();
  if (!timingSafeEqualStr(providedSig, expected)) {
    return { valid: false, reason: 'Signature mismatch.' };
  }
  return { valid: true, code: normalized, plan };
}

/**
 * Verifies Paddle Billing Webhook `Paddle-Signature: ts=<unix>;h1=<hex>` header using WebCrypto.
 */
export async function verifyPaddleSignature(
  signatureHeader: string | null,
  rawBody: string,
  webhookSecret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(';').map((kv) => {
      const [k, v] = kv.split('=');
      return [k?.trim(), v?.trim()];
    }),
  );
  const ts = Number(parts.ts);
  const h1 = parts.h1?.toLowerCase();
  if (!Number.isFinite(ts) || !h1 || Math.abs(nowSec - ts) > 300) return false;
  const expected = await hmacHex(webhookSecret, `${ts}:${rawBody}`);
  return timingSafeEqualStr(h1, expected);
}
