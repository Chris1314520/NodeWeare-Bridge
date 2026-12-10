/**
 * Admin API route table (loopback only). Each handler receives a small context and returns
 * the JSON body; throwing HttpError maps to a status code. Mutations broadcast SSE events
 * so every open window (and the paired phone, via the host room) stays in sync.
 */
import { createReadStream } from 'node:fs';
import { HttpError, readJson } from './http.mjs';
import { MAX_ATTACHMENT_BYTES } from './attachments.mjs';

// base64 grows a file by 4/3, plus the JSON around it.
const UPLOAD_BODY_LIMIT = Math.ceil(MAX_ATTACHMENT_BYTES * 1.4) + 4096;

/** Serves an attached file: images inline, everything else as a download. */
function sendAttachment(file) {
  return {
    raw: (res) => {
      const image = file.kind === 'image';
      res.writeHead(200, {
        'Content-Type': image ? file.mime : 'application/octet-stream',
        'Content-Disposition': `${image ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      });
      createReadStream(file.path).pipe(res);
    },
  };
}

/** @param {object} host  the context object assembled in host-server.mjs */
export function buildRoutes(host) {
  const ok = (data = {}) => ({ ok: true, ...data });

  return [
    // ---------- Snapshot ----------
    ['GET', '/api/bootstrap', async () => ok(await host.snapshot())],

    // ---------- Settings, activity, scheduling ----------
    ['GET', '/api/settings', async () => ok({ settings: host.getSettings() })],
    ['PATCH', '/api/settings', async ({ body }) => ok({ settings: host.patchSettings(await body()) })],
    ['POST', '/api/settings/reset', async ({ body }) => ok({ settings: host.resetSettings((await body()).scope || null) })],
    ['GET', '/api/activity', async ({ url }) => ok({ items: host.activity(url.searchParams.get('limit')) })],
    ['GET', '/api/turns', async () => ok({ turns: host.turns() })],

    // ---------- Device & security ----------
    ['POST', '/api/away', async ({ body }) => ok({ awayMode: host.setAwayMode(Boolean((await body()).enabled)) })],
    ['POST', '/api/pairing/reset', async () => ok({ device: await host.resetPairing() })],
    ['DELETE', /^\/api\/phone-approvers\/([0-9a-f]{16})$/, async ({ params }) => ok({ device: await host.revokePhoneApprover(params[0]) })],

    // ---------- Local agents ----------
    ['POST', '/api/providers/scan', async () => ok({ localAgents: await host.rescanAgents() })],
    [
      'POST',
      '/api/providers/share',
      async ({ body }) => {
        const { ref, shared, folder } = await body();
        return ok({ localAgents: await host.setAgentShared(String(ref || ''), Boolean(shared), folder ? String(folder) : null) });
      },
    ],
    ['POST', '/api/providers/custom', async ({ body }) => ok(await host.saveCustomProvider(await body()))],
    ['DELETE', /^\/api\/providers\/custom\/([^/]+)$/, async ({ params }) => ok({ localAgents: await host.deleteCustomProvider(params[0]) })],
    ['POST', '/api/providers/login', async ({ body }) => ok(host.launchLogin(String((await body()).ref || '')))],

    // ---------- Agent profiles (roles built on an installed agent) ----------
    ['POST', '/api/personas', async ({ body }) => ok(await host.savePersona(await body()))],
    ['DELETE', /^\/api\/personas\/([^/]+)$/, async ({ params }) => ok({ localAgents: await host.deletePersona(params[0]) })],

    // ---------- Account ----------
    ['POST', '/api/auth/login-gh', async () => ok({ account: await host.signInGh() })],
    ['POST', '/api/auth/login-local', async ({ body }) => ok({ account: host.signInLocal((await body()).name) })],
    [
      'POST',
      '/api/auth/logout',
      async () => {
        host.signOut();
        return ok();
      },
    ],

    // ---------- Remote PCs ----------
    ['POST', '/api/remote/connect', async ({ body }) => ok(await host.connectRemote(await body()))],
    ['POST', '/api/remote/demo-peer', async () => ok(await host.spawnDemoPeer())],
    ['DELETE', /^\/api\/remote\/([^/]+)$/, async ({ params }) => ok(await host.disconnectRemote(params[0]))],

    // ---------- Conversations ----------
    ['GET', '/api/conversations', async () => ok({ conversations: host.chatStore.listConversations() })],
    [
      'POST',
      '/api/conversations/dm',
      async ({ body }) => {
        const input = await body();
        return ok({ conversation: await host.openDm(String(input.agentRef || ''), { fresh: input.fresh === true }) });
      },
    ],
    ['POST', '/api/conversations/group', async ({ body }) => ok({ conversation: await host.createGroup(await body()) })],
    ['PATCH', /^\/api\/conversations\/([^/]+)$/, async ({ params, body }) => ok({ conversation: host.updateConversation(params[0], await body()) })],
    [
      'DELETE',
      /^\/api\/conversations\/([^/]+)$/,
      async ({ params }) => ok(await host.deleteConversation(params[0])),
    ],

    // ---------- Workspaces & tasks ----------
    ['POST', '/api/workspace/inspect', async ({ body }) => ok({ folder: await host.inspectWorkspace(String((await body()).path || '')) })],
    ['POST', '/api/conversations/task', async ({ body }) => ok({ conversation: await host.createTask(await body()) })],
    ['GET', /^\/api\/conversations\/([^/]+)\/changes$/, async ({ params }) => ok(await host.changes(params[0]))],
    ['GET', /^\/api\/conversations\/([^/]+)\/diff$/, async ({ params, url }) => ok(await host.diff(params[0], url.searchParams.get('file')))],
    ['POST', /^\/api\/conversations\/([^/]+)\/commit$/, async ({ params, body }) => ok(await host.commit(params[0], (await body()).message))],
    ['POST', /^\/api\/conversations\/([^/]+)\/reset-session$/, async ({ params }) => ok({ conversation: host.resetSessions(params[0]) })],
    [
      'GET',
      /^\/api\/conversations\/([^/]+)\/messages$/,
      async ({ params, url }) => ok({ messages: host.chatStore.listMessages(params[0], Number(url.searchParams.get('limit')) || 200) }),
    ],
    [
      'GET',
      /^\/api\/conversations\/([^/]+)\/history$/,
      async ({ params, url }) => {
        let page;
        try { page = host.chatStore.historyPage(params[0], url.searchParams.get('before'), url.searchParams.get('q') || ''); }
        catch (e) { if (e instanceof RangeError) throw new HttpError(400, e.message); throw e; }
        if (!page) throw new HttpError(404, 'Conversation not found.');
        return ok(page);
      },
    ],
    [
      'POST',
      /^\/api\/conversations\/([^/]+)\/messages$/,
      async ({ params, body }) => {
        const input = await body();
        const run = host.sendMessage(params[0], input);
        if (input.wait === true) return ok({ ...(await run), messages: host.chatStore.listMessages(params[0]) });
        return { status: 202, body: ok({ accepted: true }) };
      },
    ],
    ['GET', /^\/api\/conversations\/([^/]+)\/files$/, async ({ params, url }) => ok(host.searchFiles(params[0], url.searchParams.get('q') || ''))],
    ['GET', /^\/api\/conversations\/([^/]+)\/commands$/, async ({ params }) => ok(host.commands(params[0]))],
    ['POST', /^\/api\/conversations\/([^/]+)\/stop$/, async ({ params }) => ok({ stopped: host.groupRouter.stop(params[0]) })],

    // ---------- Attachments (composer uploads; local only) ----------
    ['POST', '/api/attachments', async ({ body }) => ok({ attachment: host.saveAttachment(await body({ limit: UPLOAD_BODY_LIMIT })) })],
    [
      'GET',
      /^\/api\/attachments\/([^/]+)$/,
      async ({ params }) => {
        const file = host.attachmentFile(params[0]);
        if (!file) throw new HttpError(404, 'Attachment not found.');
        return sendAttachment(file);
      },
    ],
    [
      'DELETE',
      /^\/api\/attachments\/([^/]+)$/,
      async ({ params }) => {
        host.deleteAttachment(params[0]);
        return ok();
      },
    ],

    // ---------- Redline approvals ----------
    [
      'POST',
      /^\/api\/approvals\/([^/]+)\/decide$/,
      async ({ params, body }) => {
        const { approved, note } = await body();
        if (!host.approvalGate.isPending(params[0])) throw new HttpError(409, 'Approval already decided or expired.');
        return ok({ item: host.approvalGate.decide(params[0], { approved: Boolean(approved), note: note || '' }) });
      },
    ],
  ];
}

/** Turns the route table into a `(req, res, url) => handled` function. */
export function createRouter(routes, { onEvents }) {
  return async function dispatch(req, res, url, send) {
    if (url.pathname === '/api/events' && req.method === 'GET') {
      onEvents(req, res);
      return true;
    }
    for (const [method, pattern, handler] of routes) {
      if (method !== req.method) continue;
      let params = [];
      if (typeof pattern === 'string') {
        if (pattern !== url.pathname) continue;
      } else {
        const m = url.pathname.match(pattern);
        if (!m) continue;
        try {
          params = m.slice(1).map((p) => decodeURIComponent(p));
        } catch {
          throw new HttpError(400, 'Malformed URL path encoding.');
        }
      }
      const result = await handler({ req, url, params, body: (opts) => readJson(req, opts?.limit) });
      if (result && typeof result.raw === 'function') result.raw(res);
      else if (result && typeof result.status === 'number' && 'body' in result) send(res, result.status, result.body);
      else send(res, 200, result);
      return true;
    }
    return false;
  };
}
