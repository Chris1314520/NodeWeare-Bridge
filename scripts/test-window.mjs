// Test window: automated self-check, fresh UI build, sample project, then a separate
// NodeWeare window (own data dir + port) that never touches the real install.
// Started by 测试/打开测试窗口.cmd; `--reset` wipes the test data first.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(process.env.LOCALAPPDATA || homedir(), 'NodeWeare-测试');
const sampleDir = join(dataDir, '示例项目');
const port = '8790';
const isWin = process.platform === 'win32';

const say = (text = '') => console.log(text);
// npm is a .cmd shim on Windows, so it goes through the shell as one fixed command line.
const npm = (line, opts = {}) => spawnSync(`npm ${line}`, { cwd: root, encoding: 'utf8', shell: true, ...opts });

function newestMtime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(full) : statSync(full).mtimeMs);
  }
  return newest;
}

function ensureInstalled() {
  if (existsSync(join(root, 'node_modules', '.bin', isWin ? 'electron.cmd' : 'electron'))) return;
  say('第一次使用，正在安装依赖（约 1-2 分钟）...');
  if (npm('run setup', { stdio: 'inherit' }).status !== 0) throw new Error('安装依赖失败');
}

function selfCheck() {
  say('① 自动检查：运行全部测试...');
  const files = ['tests', join('ui', 'tests')].flatMap((dir) =>
    readdirSync(join(root, dir)).filter((f) => f.endsWith('.test.mjs')).map((f) => join(dir, f)));
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: root, encoding: 'utf8' });
  const out = `${res.stdout}\n${res.stderr}`;
  const pass = Number(out.match(/^# pass (\d+)/m)?.[1] || 0);
  const fail = Number(out.match(/^# fail (\d+)/m)?.[1] || 0);
  if (fail || res.status !== 0) {
    say(out.split('\n').filter((l) => /not ok|Error|expected|actual/i.test(l)).slice(0, 30).join('\n'));
    say(`   ✗ ${fail} 项没通过（${pass} 项通过）。上面是出错的地方，可以截图发给 Claude。窗口照样会打开。`);
  } else {
    say(`   ✓ ${pass} 项全部通过`);
  }
}

function buildUi() {
  const index = join(root, 'web-dist', 'index.html');
  const stale = !existsSync(index) || newestMtime(join(root, 'ui', 'src')) > statSync(index).mtimeMs;
  if (!stale) return say('② 界面已是最新，跳过构建');
  say('② 界面有改动，正在重新构建...');
  const res = npm('--prefix ui run build');
  if (res.status !== 0) {
    say(res.stdout + res.stderr);
    throw new Error('界面构建失败');
  }
  say('   ✓ 构建完成');
}

function ensureSample() {
  if (existsSync(join(sampleDir, '.git'))) return say(`③ 示例项目：${sampleDir}`);
  mkdirSync(sampleDir, { recursive: true });
  writeFileSync(join(sampleDir, 'README.md'), '# 示例项目\n\n给 NodeWeare 测试编码任务用的小项目，随便改。\n');
  writeFileSync(join(sampleDir, 'math.js'), 'export function add(a, b) {\n  return a + b;\n}\n');
  writeFileSync(join(sampleDir, 'check.mjs'), "import { add } from './math.js';\nconsole.log(add(2, 3) === 5 ? 'ok' : 'wrong');\n");
  const git = (...args) => spawnSync('git', ['-c', 'user.name=NodeWeare Test', '-c', 'user.email=test@localhost', ...args], { cwd: sampleDir });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('commit', '-q', '-m', 'sample project');
  say(`③ 已新建示例项目：${sampleDir}`);
}

try {
  say('NodeWeare 测试窗口\n');
  if (process.argv.includes('--reset')) {
    rmSync(dataDir, { recursive: true, force: true });
    say(`已清空测试数据：${dataDir}\n`);
  }
  ensureInstalled();
  selfCheck();
  buildUi();
  ensureSample();
  say(`④ 正在打开测试窗口（端口 ${port}，数据在 ${dataDir}，和正式版互不影响）`);
  say('   这一版要试什么，见 测试\\本版测试清单.md。关掉窗口即结束。\n');
  // The electron package exports the path of its binary; spawn it directly (no shell).
  const electron = createRequire(join(root, 'package.json'))('electron');
  const child = spawn(electron, ['.'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, NWB_DATA_DIR: dataDir, NWB_PORT: port, NWB_TEST: '1' },
  });
  child.on('exit', (code) => process.exit(code ?? 0));
} catch (error) {
  say(`\n✗ ${error.message}。把这个窗口截图发给 Claude 即可。`);
  process.exit(1);
}
