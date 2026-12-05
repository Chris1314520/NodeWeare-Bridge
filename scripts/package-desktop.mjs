import { packager } from '@electron/packager';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const allowed = new Set(['package.json', 'LICENSE', 'desktop', 'src', 'web-dist', 'node_modules']);
const output = await packager({
  dir: root,
  name: 'NodeWeare',
  platform: 'win32',
  arch: 'x64',
  out: path.join(root, 'dist', 'desktop'),
  asar: true,
  prune: true,
  overwrite: true,
  // Packager supplies a source-relative POSIX path, including its leading slash.
  ignore: (sourcePath) => {
    const rel = sourcePath.replace(/^\/+/, '').split('/');
    if (!rel[0]) return false;
    return !allowed.has(rel[0]) || (rel[0] === 'node_modules' && ['electron', '@electron', '@electron-internal', '.bin', '.package-lock.json'].includes(rel[1]));
  }
});
if (!output.length) throw new Error('Desktop packager produced no output directory.');
console.log('Desktop bundle:', output.join('\n'));
