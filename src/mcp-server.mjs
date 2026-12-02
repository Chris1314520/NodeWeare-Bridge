/**
 * Spec-compliant MCP (Model Context Protocol) stdio server for NodeWeare Bridge.
 * Works out of the box with Codex, Claude Code, Cursor, Antigravity, Gemini CLI, etc.
 *
 * Framing: newline-delimited JSON-RPC 2.0 over stdin/stdout (logs go strictly to stderr).
 */
import readline from 'node:readline';
import { keyFingerprint } from './crypto.mjs';

const SUPPORTED_PROTOCOL_VERSION = '2025-03-26';

export const MCP_TOOLS = [
  {
    name: 'nw_status',
    description:
      'Inspect NodeWeare Bridge connection status, E2EE room fingerprint, Away Guard state, and online peers count.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'nw_list_peers',
    description:
      'List online paired devices and AI agents in the current E2EE NodeWeare room along with their declared capabilities.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'nw_request_approval',
    description:
      'Send a structured, risk-classified approval card to the paired mobile PWA console and wait for the human operator to Approve, Reject, or reply with guidance. Use before destructive commands, deploys, or blocking architectural choices.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      additionalProperties: false,
      properties: {
        taskId: { type: 'string', description: 'Optional canonical UUIDv4 for idempotent retries.' },
        title: { type: 'string', description: 'Short imperative title of the action awaiting approval.' },
        summary: { type: 'string', description: 'Plain-language context explaining why this action is needed.' },
        command: { type: 'string', description: 'Exact shell command or action string to inspect for risk.' },
        diff: { type: 'string', description: 'Optional concise diff or affected parameters (up to 4000 chars).' },
        files: { type: 'array', items: { type: 'string' }, description: 'Affected file paths.' },
        riskLevel: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] },
        timeoutSeconds: { type: 'number', minimum: 5, maximum: 600, default: 180 },
      },
    },
  },
  {
    name: 'nw_delegate_task',
    description:
      'Delegate a bounded, idempotent JSON task to another paired agent on this or another machine (e.g., GPU worker, backend agent, reviewer) and optionally require mobile approval first.',
    inputSchema: {
      type: 'object',
      required: ['targetPeer', 'title', 'instructions'],
      additionalProperties: false,
      properties: {
        taskId: { type: 'string', description: 'Optional canonical UUIDv4 for idempotent retries.' },
        targetPeer: { type: 'string', description: 'agentId of the destination peer from nw_list_peers.' },
        capability: { type: 'string', default: 'task.review' },
        title: { type: 'string' },
        instructions: { type: 'string', description: 'Task description treated as untrusted data by the peer.' },
        context: { type: 'object', description: 'Optional structured JSON metadata.' },
        requireMobileApproval: { type: 'boolean', default: false },
        wait: { type: 'boolean', default: true },
        timeoutSeconds: { type: 'number', minimum: 5, maximum: 600, default: 180 },
      },
    },
  },
  {
    name: 'nw_poll_inbox',
    description: 'Read pending cross-agent tasks assigned to this local agent from the durable SQLite inbox.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'nw_complete_task',
    description: 'Mark an assigned cross-agent task as completed or failed and send the structured result back over E2EE.',
    inputSchema: {
      type: 'object',
      required: ['taskId', 'output'],
      additionalProperties: false,
      properties: {
        taskId: { type: 'string' },
        ok: { type: 'boolean', default: true },
        output: { type: 'string' },
        data: { type: 'object' },
      },
    },
  },
  {
    name: 'nw_check_task',
    description: 'Look up the durable status and result of any approval or delegated task by its UUIDv4.',
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      additionalProperties: false,
      properties: { taskId: { type: 'string' } },
    },
  },
];

export function createMcpHandler(client) {
  async function callTool(name, args = {}) {
    switch (name) {
      case 'nw_status':
        return {
          connected: client.connected,
          roomId: client.roomId,
          agentId: client.agentId,
          agentName: client.agentName,
          keyFingerprint: keyFingerprint(client.keyB64),
          awayMode: client.awayMode,
          onlinePeers: client.listPeers({ includeSelf: true }).length,
        };
      case 'nw_list_peers':
        return { peers: client.listPeers({ includeSelf: true }) };
      case 'nw_request_approval':
        return client.requestApproval({
          taskId: args.taskId || globalThis.crypto.randomUUID(),
          title: args.title,
          summary: args.summary || '',
          command: args.command || '',
          diff: args.diff || '',
          files: args.files || [],
          requestedRisk: args.riskLevel || null,
          timeoutMs: (Number(args.timeoutSeconds) || 180) * 1000,
          wait: true,
        });
      case 'nw_delegate_task':
        return client.delegateTask({
          taskId: args.taskId || globalThis.crypto.randomUUID(),
          targetPeer: args.targetPeer,
          capability: args.capability || 'task.review',
          title: args.title,
          instructions: args.instructions,
          context: args.context || {},
          requireMobileApproval: Boolean(args.requireMobileApproval),
          wait: args.wait !== false,
          timeoutMs: (Number(args.timeoutSeconds) || 180) * 1000,
        });
      case 'nw_poll_inbox':
        return { tasks: client.pollInbox({ onlyPending: true }) };
      case 'nw_complete_task':
        return client.completeTask(args.taskId, {
          ok: args.ok !== false,
          output: args.output,
          data: args.data ?? null,
        });
      case 'nw_check_task': {
        const item = client.store.get(args.taskId);
        if (!item) throw new Error(`Task ${args.taskId} not found.`);
        return item;
      }
      default:
        throw new Error(`Unknown MCP tool: ${name}`);
    }
  }

  return async function handleJsonRpc(req) {
    if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id: req?.id ?? null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
      };
    }

    // Notifications (no id) expect no response
    if (req.id === undefined && req.method.startsWith('notifications/')) {
      return null;
    }

    try {
      if (req.method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id: req.id,
          result: {
            protocolVersion: req.params?.protocolVersion || SUPPORTED_PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'nodeweare-bridge', version: '1.0.0' },
          },
        };
      }
      if (req.method === 'ping') {
        return { jsonrpc: '2.0', id: req.id, result: {} };
      }
      if (req.method === 'tools/list') {
        return { jsonrpc: '2.0', id: req.id, result: { tools: MCP_TOOLS } };
      }
      if (req.method === 'tools/call') {
        const toolName = req.params?.name;
        const toolArgs = req.params?.arguments || {};
        try {
          const data = await callTool(toolName, toolArgs);
          return {
            jsonrpc: '2.0',
            id: req.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              isError: false,
            },
          };
        } catch (toolErr) {
          return {
            jsonrpc: '2.0',
            id: req.id,
            result: {
              content: [{ type: 'text', text: `Error: ${toolErr?.message || String(toolErr)}` }],
              isError: true,
            },
          };
        }
      }
      return {
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id: req.id ?? null,
        error: { code: -32603, message: err?.message || 'Internal MCP server error.' },
      };
    }
  };
}

export function runMcpStdioServer(client, { input = process.stdin, output = process.stdout } = {}) {
  const handle = createMcpHandler(client);
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      output.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`,
      );
      return;
    }
    const resp = await handle(parsed);
    if (resp) {
      output.write(`${JSON.stringify(resp)}\n`);
    }
  });

  return rl;
}
