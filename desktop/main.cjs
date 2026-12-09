/**
 * Minimal Electron desktop shell for NodeWeare.
 * Spawns the local NodeWeare host and loads the UI in one seamless window: no native title bar or
 * menu bar (Mac-app style). On Windows / Linux the system window buttons float, transparent, over
 * the top-right corner; on macOS the traffic lights sit inset at the top-left. The page reserves
 * that corner itself (Window Controls Overlay geometry) and makes its top strip draggable.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, powerSaveBlocker, shell, session } = require('electron');
const path = require('node:path');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let hostInstance = null;
let closing = false;
const isMac = process.platform === 'darwin';
// Same height as the sidebar head and the conversation header, so the window buttons line up with them.
const TITLE_BAR_HEIGHT = 52;
const symbolColorFor = (dark) => (dark ? '#9A9AA1' : '#6F6F79');
// "Let the phone connect" is remembered (network.json in the data dir), so it survives a normal restart.
function networkFile() {
  const base = process.env.NWB_DATA_DIR ? path.resolve(process.env.NWB_DATA_DIR) : path.join(os.homedir(), '.nodeweare-bridge');
  return path.join(base, 'network.json');
}
function savedLan() {
  try {
    return JSON.parse(readFileSync(networkFile(), 'utf8')).lan === true;
  } catch {
    return false;
  }
}
function saveLan(on) {
  try {
    mkdirSync(path.dirname(networkFile()), { recursive: true });
    writeFileSync(networkFile(), JSON.stringify({ lan: Boolean(on) }));
  } catch {
    // the menu choice still applies to this launch
  }
}
const lanMode = process.argv.includes('--lan') || (!process.argv.includes('--local') && savedLan());
// Started by 测试/打开测试窗口.cmd: separate data dir and port, labelled window.
const testMode = process.env.NWB_TEST === '1';
if (process.env.NWB_DATA_DIR) {
  const dir = path.resolve(process.env.NWB_DATA_DIR, 'desktop-ui');
  mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
}
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

async function changeNetworkMode(nextLan) {
  if (nextLan === lanMode) return true;
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'NodeWeare · 连接范围',
    message: nextLan ? '只在你信任的局域网开放配对中继？' : '切换回仅本机连接？',
    detail: '应用将重启，当前运行中的对话会停止。电脑管理接口仍仅限本机；不要把配对密钥分享给陌生人。',
    buttons: ['取消', '保存并重启'],
    defaultId: 0, cancelId: 0,
  });
  if (result.response !== 1) return false;
  saveLan(nextLan);
  const args = process.argv.slice(1).filter((arg) => arg !== '--lan' && arg !== '--tunnel' && arg !== '--local');
  args.push(nextLan ? '--lan' : '--local');
  if (hostInstance && !closing) {
    closing = true;
    const host = hostInstance;
    hostInstance = null;
    await host.stop().catch(() => {});
  }
  app.releaseSingleInstanceLock();
  app.relaunch({ args });
  app.quit();
}

/**
 * macOS keeps its menu (in the system menu bar, where Mac apps have it; also what makes the edit
 * shortcuts work there). Windows / Linux get no menu bar at all: copy / paste / undo work natively,
 * and the network switch lives in the app (Devices).
 */
function installMenu() {
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'NodeWeare', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] },
    { label: '连接', submenu: [
      { label: '仅本机', type: 'radio', checked: !lanMode, click: () => { changeNetworkMode(false).finally(installMenu); } },
      { label: '可信局域网（iOS 配对）', type: 'radio', checked: lanMode, click: () => { changeNetworkMode(true).finally(installMenu); } },
    ] },
    { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: '视图', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]));
}

let sleepBlocker = null;
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'notifications']);

async function createWindow() {
  const hostModuleUrl = pathToFileURL(path.resolve(__dirname, '../src/host-server.mjs')).href;
  const { createNodeWeareHost } = await import(hostModuleUrl);
  hostInstance = await createNodeWeareHost({
    host: lanMode ? '0.0.0.0' : '127.0.0.1',
    port: Number(process.env.NWB_PORT) || 8780,
    useTunnel: process.argv.includes('--tunnel'),
    // Settings -> Threads -> keep awake: stop the PC sleeping while agents work (screen may still turn off).
    onKeepAwake: (on) => {
      if (on && sleepBlocker === null) sleepBlocker = powerSaveBlocker.start('prevent-app-suspension');
      if (!on && sleepBlocker !== null) {
        powerSaveBlocker.stop(sleepBlocker);
        sleepBlocker = null;
      }
    },
  });

  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0A0A0A' : '#FCFCFC',
    title: testMode ? 'NodeWeare · 测试窗口（独立数据，不影响正式版）' : 'NodeWeare',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    titleBarOverlay: isMac
      ? true
      : { color: '#00000000', symbolColor: symbolColorFor(nativeTheme.shouldUseDarkColors), height: TITLE_BAR_HEIGHT },
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (['https:', 'http:'].includes(new URL(url).protocol)) shell.openExternal(url).catch(() => {});
    } catch {}
    return { action: 'deny' };
  });
  const adminOrigin = `http://127.0.0.1:${hostInstance.port}`;
  const isAdminOrigin = (url) => {
    try {
      return new URL(url).origin === adminOrigin;
    } catch {
      return false;
    }
  };
  session.defaultSession.setPermissionCheckHandler((contents, permission, requestingOrigin) => {
    return ALLOWED_PERMISSIONS.has(permission) && (isAdminOrigin(requestingOrigin) || isAdminOrigin(contents?.getURL() || ''));
  });
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission) && isAdminOrigin(contents?.getURL() || ''));
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAdminOrigin(url)) event.preventDefault();
  });
  mainWindow.webContents.on('will-redirect', (event, url) => {
    if (!isAdminOrigin(url)) event.preventDefault();
  });
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  // Native folder picker for task workspaces; only answers our own window.
  ipcMain.removeHandler('nodeweare:pick-folder');
  ipcMain.handle('nodeweare:pick-folder', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return null;
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
  });
  // Devices -> "let the phone connect": same confirm-and-restart as the menu's network switch.
  ipcMain.removeHandler('nodeweare:set-lan');
  ipcMain.handle('nodeweare:set-lan', async (event, on) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return false;
    return changeNetworkMode(on === true);
  });
  ipcMain.removeHandler('nodeweare:network');
  ipcMain.handle('nodeweare:network', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return null;
    return { lan: lanMode };
  });
  // The page's theme (System / Light / Dark) decides the window buttons' symbol colour.
  ipcMain.removeAllListeners('nodeweare:theme');
  ipcMain.on('nodeweare:theme', (event, dark) => {
    if (isMac || !mainWindow || event.sender !== mainWindow.webContents) return;
    mainWindow.setTitleBarOverlay({ color: '#00000000', symbolColor: symbolColorFor(dark === true), height: TITLE_BAR_HEIGHT });
  });
  // Settings -> About: open the data folder in Explorer. Only the data dir, nothing the page names.
  ipcMain.removeHandler('nodeweare:open-data-dir');
  ipcMain.handle('nodeweare:open-data-dir', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return false;
    const { getDataDir } = await import(pathToFileURL(path.resolve(__dirname, '../src/config.mjs')).href);
    return (await shell.openPath(getDataDir())) === '';
  });
  if (testMode) mainWindow.on('page-title-updated', (event) => event.preventDefault());
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  installMenu();

  await mainWindow.loadURL(`http://127.0.0.1:${hostInstance.port}/`);
}

if (primary) {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.whenReady().then(createWindow).catch((error) => {
    dialog.showErrorBox('NodeWeare 无法启动', '请确认本地服务端口未被占用、桌面构建已完成。\n' + String(error.message || error));
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!hostInstance || closing) return;
    event.preventDefault(); closing = true;
    const host = hostInstance; hostInstance = null;
    host.stop().catch(() => {}).finally(() => app.quit());
  });
}
