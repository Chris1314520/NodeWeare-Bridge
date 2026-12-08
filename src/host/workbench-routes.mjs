/**
 * Admin API for the v4.2 right-hand panels (terminal, files, undo, checkpoints, branches / push / PR).
 * Same shape as routes.mjs: [method, path or regex, handler].
 */
import { createReadStream, statSync } from 'node:fs';
import { extname } from 'node:path';
import { HttpError } from './http.mjs';

const IMAGE_MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.bmp': 'image/bmp', '.ico': 'image/x-icon',
};
const C = '/api/conversations/([^/]+)';
const at = (suffix) => new RegExp(`^${C}${suffix}$`);

/** @param {object} wb  workbench.methods */
export function buildWorkbenchRoutes(wb) {
  const ok = (data = {}) => ({ ok: true, ...data });
  return [
    // ---------- Files ----------
    ['GET', at('/tree'), async ({ params, url }) => ok(await wb.listFiles(params[0], url.searchParams.get('path') || ''))],
    ['GET', at('/file'), async ({ params, url }) => ok({ file: await wb.readFile(params[0], url.searchParams.get('path') || '') })],
    [
      'GET',
      at('/file/raw'),
      async ({ params, url }) => {
        const abs = wb.filePath(params[0], url.searchParams.get('path') || '');
        const mime = IMAGE_MIME[extname(abs).toLowerCase()];
        if (!mime) throw new HttpError(415, 'Only images are served raw.');
        try {
          if (!statSync(abs).isFile()) throw new Error();
        } catch {
          throw new HttpError(404, 'That file does not exist.');
        }
        return {
          raw: (res) => {
            res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
            createReadStream(abs).pipe(res);
          },
        };
      },
    ],

    // ---------- Terminal ----------
    ['GET', at('/terminal'), async ({ params }) => ok({ terminal: wb.terminal(params[0]) })],
    ['POST', at('/terminal/input'), async ({ params, body }) => ok({ terminal: await wb.terminalInput(params[0], (await body()).line) })],
    ['POST', at('/terminal/interrupt'), async ({ params }) => ok({ terminal: await wb.terminalInterrupt(params[0]) })],
    ['POST', at('/terminal/clear'), async ({ params }) => ok({ terminal: wb.terminalClear(params[0]) })],
    ['DELETE', at('/terminal'), async ({ params }) => ok(wb.terminalKill(params[0]))],

    // ---------- Undo one edit / go back to before a turn ----------
    ['POST', at('/edits/([^/]+)/undo'), async ({ params, body }) => ok(await wb.undoEdit(params[0], params[1], { force: (await body()).force === true }))],
    ['GET', at('/checkpoints/([^/]+)'), async ({ params }) => ok(await wb.checkpointPreview(params[0], params[1]))],
    ['POST', at('/checkpoints/([^/]+)/restore'), async ({ params }) => ok(await wb.restoreCheckpoint(params[0], params[1]))],

    // ---------- Branches, push, pull requests ----------
    ['GET', at('/branches'), async ({ params }) => ok({ git: await wb.branches(params[0]) })],
    [
      'POST',
      at('/branches'),
      async ({ params, body }) => {
        const { name, create } = await body();
        return ok({ git: await wb.switchBranch(params[0], name, create) });
      },
    ],
    ['POST', at('/push'), async ({ params }) => ok({ git: await wb.push(params[0]) })],
    ['GET', at('/pr'), async ({ params }) => ok(await wb.pullRequest(params[0]))],
    ['POST', at('/pr'), async ({ params, body }) => ok(await wb.createPullRequest(params[0], await body()))],
  ];
}
