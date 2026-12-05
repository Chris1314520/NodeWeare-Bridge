/**
 * Static file serving for the two built front-ends:
 *   - Desktop UI  (ui/ -> web-dist/)               served on the loopback admin port at `/`
 *   - Mobile app  (mobile/ uni-app H5 -> mobile/dist/build/h5)  served on both ports at `/m/`
 *
 * Hashed assets are cached immutably, HTML is revalidated, and text assets are gzip'd once and
 * memoised (phones on 4G / tunnels feel the difference).
 */
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
export const DESKTOP_DIST = resolve(ROOT, 'web-dist');
export const MOBILE_DIST = resolve(ROOT, 'mobile/dist/build/h5');
export const MOBILE_BASE = '/m/';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.webmanifest']);
const gzipCache = new Map(); // path -> { mtimeMs, body }

function notBuiltPage(what, command) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NodeWeare</title><body style="font:15px/1.6 system-ui;background:#0c0d10;color:#e8e9ec;display:grid;place-items:center;height:100vh;margin:0">
<div style="max-width:420px;padding:24px"><h2 style="margin:0 0 8px;font-weight:600">${what} 还没有构建</h2>
<p style="color:#9a9ca4;margin:0 0 16px">在项目根目录运行一次：</p>
<pre style="background:#17181c;padding:12px 14px;border-radius:10px">${command}</pre></div>`;
}

function safeJoin(root, relPath) {
  const full = resolve(root, `.${relPath}`);
  return full === root || full.startsWith(root + sep) ? full : null;
}

async function sendFile(req, res, filePath, { frameDeny = true } = {}) {
  const ext = extname(filePath).toLowerCase();
  const isHtml = ext === '.html';
  const hashed = /[.-][A-Za-z0-9_-]{8,}\.(js|css|woff2|png|svg)$/.test(filePath);
  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': isHtml ? 'no-cache' : hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
  };
  if (isHtml) {
    headers['Content-Security-Policy'] =
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'";
  }
  if (frameDeny) headers['X-Frame-Options'] = 'DENY'; // approve buttons must never be clickjacked

  let body;
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
    const { mtimeMs } = statSync(filePath);
    const cached = gzipCache.get(filePath);
    if (cached && cached.mtimeMs === mtimeMs) body = cached.body;
    else {
      body = gzipSync(await readFile(filePath));
      gzipCache.set(filePath, { mtimeMs, body });
    }
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  } else {
    body = await readFile(filePath);
  }
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

function redirect(res, location) {
  // Browsers carry the URL #fragment (E2EE pairing key) across redirects automatically.
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  });
  res.end(html);
}

/** Mobile uni-app H5 (history router) with SPA fallback. */
async function serveMobile(req, res, pathname) {
  if (process.env.NWB_ENABLE_LEGACY_H5 !== '1') {
    sendHtml(res, 200, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NodeWeare</title><main style="max-width:36rem;margin:12vh auto;padding:1.5rem;font:16px/1.6 system-ui"><h1>NodeWeare</h1><p>Open the native iOS app and scan the pairing QR from your desktop.</p><p>请在 NodeWeare iOS 客户端内扫码连接电脑。</p></main>');
    return true;
  }
  if (!existsSync(resolve(MOBILE_DIST, 'index.html'))) {
    sendHtml(res, 503, notBuiltPage('手机端', 'npm run build:mobile'));
    return true;
  }
  const rel = pathname.slice(MOBILE_BASE.length - 1) || '/';
  const candidate = safeJoin(MOBILE_DIST, rel);
  if (candidate && rel !== '/' && existsSync(candidate) && statSync(candidate).isFile()) {
    await sendFile(req, res, candidate);
    return true;
  }
  if (extname(rel)) return false; // a missing asset is a real 404
  await sendFile(req, res, resolve(MOBILE_DIST, 'index.html'));
  return true;
}

/**
 * @returns {Promise<boolean>} true when handled.
 * `site` = 'admin' (loopback desktop) | 'public' (relay port: mobile only, never the desktop UI).
 */
export async function serveStatic(req, res, pathname, site) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;

  // Legacy v2.0 PWA links (/app.html#room=..&key=..) keep working.
  const legacy = { '/app': MOBILE_BASE, '/app.html': MOBILE_BASE, '/m': MOBILE_BASE, '/mobile-demo.html': `${MOBILE_BASE}?demo=1` };
  if (legacy[pathname]) {
    redirect(res, legacy[pathname]);
    return true;
  }
  if (pathname.startsWith(MOBILE_BASE)) return (await serveMobile(req, res, pathname)) !== false;

  if (site === 'public') {
    if (pathname !== '/') return false;
    redirect(res, MOBILE_BASE);
    return true;
  }

  if (!existsSync(resolve(DESKTOP_DIST, 'index.html'))) {
    if (pathname !== '/' && pathname !== '/index.html') return false;
    sendHtml(res, 503, notBuiltPage('桌面端', 'npm run build'));
    return true;
  }
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = safeJoin(DESKTOP_DIST, rel);
  if (file && existsSync(file) && statSync(file).isFile()) {
    await sendFile(req, res, file);
    return true;
  }
  if (extname(rel)) return false;
  await sendFile(req, res, resolve(DESKTOP_DIST, 'index.html'));
  return true;
}
