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
  /** Opens (true) or closes (false) the pairing relay to the trusted LAN; asks, then restarts the app. */
  setLan: (on) => ipcRenderer.invoke('nodeweare:set-lan', on === true),
  /** { lan: boolean } — is the pairing relay reachable from the LAN right now? */
  network: () => ipcRenderer.invoke('nodeweare:network'),
  /** Tells the window which theme the page shows, so the window buttons match it. */
  setTheme: (dark) => ipcRenderer.send('nodeweare:theme', dark === true),
});
