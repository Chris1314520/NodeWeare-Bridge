/**
 * Zero-Knowledge Lock-Screen Push Wakeup.
 * Solves iOS/Android background WebSocket freeze by sending a strictly redacted
 * alert (NO commands, NO diffs, NO file paths, NO keys) to wake the operator's screen.
 *
 * Supported out of the box via a single URL:
 * - Bark (iOS): https://api.day.app/<bark_key>
 * - ntfy.sh (iOS/Android): https://ntfy.sh/<topic>
 * - Feishu / Lark Bot: https://open.feishu.cn/open-apis/bot/v2/hook/<token>
 * - Generic JSON Webhook: any https:// endpoint
 */

export async function sendRedactedPushAlert(notifyUrl, { riskLevel = 'HIGH', agentName = 'Agent', openUrl = '' } = {}) {
  const target = String(notifyUrl || process.env.NWB_NOTIFY_URL || '').trim();
  if (!target) return false;

  const title = `NodeWeare · ${riskLevel} Approval Needed`;
  const body = `${agentName} is waiting for your 1-tap approval on mobile console.`;

  try {
    const parsed = new URL(target);
    // 1) Feishu / Lark Custom Bot Webhook
    if (parsed.hostname.includes('feishu.cn') || parsed.hostname.includes('larksuite.com')) {
      const text = openUrl ? `⚠️ ${title}\n${body}\n${openUrl}` : `⚠️ ${title}\n${body}`;
      const res = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msg_type: 'text', content: { text } }),
        signal: AbortSignal.timeout(4000),
      });
      return res.ok;
    }

    // 2) Bark (iOS)
    if (parsed.hostname.includes('day.app') || parsed.searchParams.get('provider') === 'bark') {
      const cleanBase = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
      const res = await fetch(cleanBase, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          title,
          body,
          group: 'NodeWeare',
          level: riskLevel === 'CRITICAL' ? 'timeSensitive' : 'active',
          ...(openUrl ? { url: openUrl } : {}),
        }),
        signal: AbortSignal.timeout(4000),
      });
      return res.ok;
    }

    // 3) ntfy.sh
    if (parsed.hostname.includes('ntfy.sh') || parsed.searchParams.get('provider') === 'ntfy') {
      const headers = {
        Title: title,
        Priority: riskLevel === 'CRITICAL' ? 'urgent' : 'high',
        Tags: 'shield,warning',
      };
      if (openUrl) headers.Click = openUrl;
      const res = await fetch(target, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(4000),
      });
      return res.ok;
    }

    // 4) Generic JSON Webhook
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'approval.pending', riskLevel, agentName, title, body, ts: Date.now() }),
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
