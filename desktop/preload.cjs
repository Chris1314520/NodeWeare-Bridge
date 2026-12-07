/**
 * Minimal, explicit bridge from the sandboxed renderer to native desktop features.
 * Only exposes what the UI needs; no Node APIs leak into the page.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nodeweare', {
  /** Opens the OS folder picker; resolves to an absolute path or null when cancelled. */
  pickFolder: () => ipcRenderer.invoke('nodeweare:pick-folder'),
  /** Opens NodeWeare's own data folder in the file manager. */
  openDataDir: () => ipcRenderer.invoke('nodeweare:open-data-dir'),
});
