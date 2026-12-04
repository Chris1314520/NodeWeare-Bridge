/**
 * Minimal Electron Desktop Shell for NodeWeare v2.0.
 * Spawns the local NodeWeare Host Server automatically and loads the clean ToDesk-style UI.
 */
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let hostInstance = null;

async function createWindow() {
  const hostModuleUrl = pathToFileURL(path.resolve(__dirname, '../src/host-server.mjs')).href;
  const { createNodeWeareHost } = await import(hostModuleUrl);
  hostInstance = await createNodeWeareHost({
    host: '127.0.0.1',
    port: Number(process.env.NWB_PORT) || 8780,
    useTunnel: process.argv.includes('--tunnel'),
  });

  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: '#0B0D11',
    title: `NodeWeare — ${hostInstance.profile.deviceId}`,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${hostInstance.port}/`);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', async () => {
  if (hostInstance) {
    await hostInstance.stop();
    hostInstance = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
