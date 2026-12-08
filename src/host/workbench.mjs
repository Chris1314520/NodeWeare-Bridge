/**
 * v4.2 workbench: everything the right-hand panels do with a conversation's folder —
 * terminal, files, undoing one edit, going back to before a turn (checkpoints), branches, push and PRs.
 * All of it is local-only (admin API on 127.0.0.1); phones and remote PCs never reach these.
 */
import { join } from 'node:path';
import { HttpError } from './http.mjs';
import { createTerminals } from './terminals.mjs';
import { EditJournal } from '../workspace/edit-journal.mjs';
import { checkpointChanges, createCheckpoint, restoreCheckpoint } from '../workspace/checkpoints.mjs';
import { listDir, readFileForPanel, safeJoin } from '../workspace/file-browser.mjs';
import { branchInfo, createPr, currentPr, ghStatus, pushBranch, switchBranch } from '../workspace/git-remote.mjs';

/**
 * @param {{
 *   chatStore: object, groupRouter: object, broadcast: (evt: object) => void, dataDir: string,
 *   folderOf: (conv: object) => string | null,
 * }} deps
 */
export function createWorkbench({ chatStore, groupRouter, broadcast, dataDir, folderOf }) {
  const terminals = createTerminals({ broadcast });
  const journal = new EditJournal(join(dataDir, 'edits'));

  const conversation = (id) => {
    const conv = chatStore.getConversation(id);
    if (!conv) throw new HttpError(404, 'Conversation not found.');
    return conv;
  };
  const folder = (id) => {
    const dir = folderOf(conversation(id));
    if (!dir) throw new HttpError(400, 'This conversation has no folder.');
    return dir;
  };
  const gitFolder = (id) => {
    const conv = conversation(id);
    if (!conv.workspace?.cwd) throw new HttpError(400, 'This conversation has no folder.');
    return conv.workspace.cwd;
  };
  const whenIdle = (id) => {
    if (groupRouter.listBusy().includes(id)) throw new HttpError(409, 'Wait for the agent to finish first.');
  };
  const wrap = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(err.code === 'conflict' ? 409 : 400, err.message);
    }
  };

  /** Rewrites one agent message's meta and tells every window. */
  function patchMessageMeta(messageId, fn) {
    const msg = chatStore.getMessage(messageId);
    if (!msg) return null;
    const updated = chatStore.updateMessage(messageId, { meta: fn({ ...(msg.meta || {}) }) });
    if (updated) broadcast({ type: 'message.updated', message: updated });
    return updated;
  }

  /** The message in a conversation whose tool timeline holds `toolId` (newest first). */
  function messageWithTool(conversationId, toolId) {
    return chatStore.listMessages(conversationId, 400).reverse().find((m) => m.meta?.tools?.some((t) => t.id === toolId)) || null;
  }

  return {
    terminals,
    journal,

    /** Snapshot before a turn — only for git folders, never for "this computer". */
    async checkpointFor(conv) {
      const ws = conv?.workspace;
      if (!ws?.cwd || ws.computer || !ws.isGit) return null;
      return createCheckpoint(ws.cwd, conv.name).catch(() => null);
    },

    removeForConversation(id) {
      terminals.kill(id);
      journal.removeForConversation(id);
    },

    close() {
      terminals.closeAll();
    },

    methods: {
      // ---------- Files ----------
      listFiles: (id, rel) => wrap(() => listDir(folder(id), rel)),
      readFile: (id, rel) => wrap(() => readFileForPanel(folder(id), rel)),
      filePath: (id, rel) => safeJoin(folder(id), rel),

      // ---------- Terminal ----------
      terminal: (id) => terminals.view(id),
      terminalInput: (id, line) => wrap(() => terminals.input(id, folder(id), line)),
      terminalInterrupt: (id) => wrap(() => terminals.interrupt(id)),
      terminalClear: (id) => terminals.clear(id),
      terminalKill: (id) => ({ killed: terminals.kill(id) }),

      // ---------- Undo one edit ----------
      undoEdit: (id, toolId, { force = false } = {}) =>
        wrap(() => {
          whenIdle(id);
          const res = journal.undo(id, toolId, { force });
          const msg = messageWithTool(id, toolId);
          if (msg) patchMessageMeta(msg.id, (meta) => ({ ...meta, tools: meta.tools.map((t) => (t.id === toolId ? { ...t, undone: true } : t)) }));
          return res;
        }),

      // ---------- Checkpoints ----------
      checkpointPreview: (id, messageId) =>
        wrap(async () => {
          const msg = chatStore.getMessage(messageId);
          const sha = msg?.conversationId === id ? msg.meta?.checkpoint?.sha : null;
          if (!sha) throw new HttpError(404, 'No checkpoint for that turn.');
          return { files: await checkpointChanges(gitFolder(id), sha) };
        }),
      restoreCheckpoint: (id, messageId) =>
        wrap(async () => {
          whenIdle(id);
          const msg = chatStore.getMessage(messageId);
          const sha = msg?.conversationId === id ? msg.meta?.checkpoint?.sha : null;
          if (!sha) throw new HttpError(404, 'No checkpoint for that turn.');
          const res = await restoreCheckpoint(gitFolder(id), sha);
          patchMessageMeta(messageId, (meta) => ({ ...meta, checkpoint: { ...meta.checkpoint, restoredAt: Date.now() } }));
          broadcast({ type: 'workspace.changed', conversationId: id });
          return res;
        }),

      // ---------- Branches, push, pull requests ----------
      branches: (id) => wrap(() => branchInfo(gitFolder(id))),
      switchBranch: (id, name, create) =>
        wrap(async () => {
          whenIdle(id);
          const res = await switchBranch(gitFolder(id), String(name || ''), { create: Boolean(create) });
          const conv = conversation(id);
          chatStore.setWorkspace(id, { ...conv.workspace, branch: res.current });
          broadcast({ type: 'conversation.updated', conversation: chatStore.getConversation(id) });
          broadcast({ type: 'workspace.changed', conversationId: id });
          return res;
        }),
      push: (id) =>
        wrap(async () => {
          whenIdle(id);
          return pushBranch(gitFolder(id));
        }),
      pullRequest: (id) => wrap(async () => ({ pr: await currentPr(gitFolder(id)), gh: await ghStatus() })),
      createPullRequest: (id, input = {}) =>
        wrap(async () => {
          whenIdle(id);
          return { pr: await createPr(gitFolder(id), { title: input.title, body: input.body, draft: Boolean(input.draft) }) };
        }),
    },
  };
}
