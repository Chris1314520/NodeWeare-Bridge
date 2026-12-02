/**
 * HMAC-SHA256 signed redeem code generator & verifier.
 * Lets a solo dev generate batches of codes offline and upload them straight
 * to 面包多 (Mianbaoduo) / 爱发电 (Aifadian) auto-delivery with zero payment webhook glue.
 *
 * Format: NWB-<SKU>-<8HEX_NONCE>-<12HEX_SIG>
 * Example: NWB-PACK5K-4F9A21C0-8B7E1D3A90F2
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const CODE_PLANS = {
  PACK5K: {
    sku: 'PACK5K',
    name: 'Early Bird 5,000-Task Pack (25,000 Encrypted Frames · Never Expires)',
    nameZh: '早鸟 5,000 次跨机任务包（25,000 加密帧 · 永不过期）',
    priceCny: 9.9,
    priceUsd: 4.9,
    creditsDelta: 25_000,
    proDays: 0,
  },
  PRO30D: {
    sku: 'PRO30D',
    name: 'Pro Monthly (30 Days Unlimited Relay)',
    nameZh: 'Pro 月卡（30 天不限次公网加密中继）',
    priceCny: 14.9,
    priceUsd: 4.9,
    creditsDelta: 0,
    proDays: 30,
  },
  PRO365D: {
    sku: 'PRO365D',
    name: 'Pro Annual (365 Days Unlimited Relay)',
    nameZh: 'Pro 年卡（365 天不限次公网加密中继）',
    priceCny: 99,
    priceUsd: 39,
    creditsDelta: 0,
    proDays: 365,
  },
  TEAM30D: {
    sku: 'TEAM30D',
    name: 'Team Monthly (30 Days Multi-Operator Pool)',
    nameZh: 'Team 团队月卡（30 天共享节点池 + 审计）',
    priceCny: 69,
    priceUsd: 19,
    creditsDelta: 0,
    proDays: 30,
    team: true,
  },
};

function signPayload(sku, nonce, secret) {
  return createHmac('sha256', secret)
    .update(`NWB:v1:${sku}:${nonce}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
}

export function generateRedeemCode(sku, secret) {
  if (!CODE_PLANS[sku]) {
    throw new Error(`Unknown SKU: ${sku}. Valid SKUs: ${Object.keys(CODE_PLANS).join(', ')}`);
  }
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new Error('Signing secret must be at least 16 characters.');
  }
  const nonce = randomBytes(4).toString('hex').toUpperCase();
  const sig = signPayload(sku, nonce, secret);
  return `NWB-${sku}-${nonce}-${sig}`;
}

export function generateBatchCodes(sku, count, secret) {
  const safeCount = Math.max(1, Math.min(1000, Number(count) || 1));
  const seen = new Set();
  const codes = [];
  while (codes.length < safeCount) {
    const code = generateRedeemCode(sku, secret);
    if (!seen.has(code)) {
      seen.add(code);
      codes.push(code);
    }
  }
  return codes;
}

export function verifyRedeemCode(rawCode, secret) {
  if (typeof rawCode !== 'string' || typeof secret !== 'string' || secret.length < 16) {
    return { valid: false, reason: 'Invalid input or server signing secret.' };
  }
  const normalized = rawCode.trim().toUpperCase();
  const parts = normalized.split('-');
  if (parts.length !== 4 || parts[0] !== 'NWB') {
    return { valid: false, reason: 'Malformed code format.' };
  }
  const [, sku, nonce, providedSig] = parts;
  const plan = CODE_PLANS[sku];
  if (!plan) {
    return { valid: false, reason: `Unknown plan SKU: ${sku}` };
  }
  if (!/^[0-9A-F]{8}$/.test(nonce) || !/^[0-9A-F]{12}$/.test(providedSig)) {
    return { valid: false, reason: 'Invalid nonce or signature encoding.' };
  }
  const expectedSig = signPayload(sku, nonce, secret);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Signature mismatch.' };
  }
  return { valid: true, code: normalized, plan };
}
