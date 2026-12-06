// Money Hub — auto-update from GitHub Releases (github.com/Nithin0029/Fund-Tracker).
// Flow: check on launch and every 4 hours -> download quietly -> tell the window -> install on "Restart" or on next quit.
const { app, ipcMain } = require('electron');

let state = { status: 'idle', version: null, progress: 0, error: null, notes: null };
let win = null;

function send() { if (win && !win.isDestroyed()) win.webContents.send('update:state', { ...state, current: app.getVersion() }); }
function set(patch) { state = { ...state, ...patch }; send(); }

function setupUpdater(getWindow) {
  ipcMain.handle('update:get', () => ({ ...state, current: app.getVersion(), packaged: app.isPackaged }));

  if (!app.isPackaged) {
    // `npm start` during development: nothing to update.
    ipcMain.handle('update:check', () => ({ ...state, status: 'dev', current: app.getVersion() }));
    ipcMain.handle('update:install', () => false);
    return;
  }

  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;          // download in the background
  autoUpdater.autoInstallOnAppQuit = true;  // if ignored, install when the app is closed
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => set({ status: 'latest' }));
  autoUpdater.on('update-available', (i) => set({ status: 'downloading', version: i.version, progress: 0, notes: plain(i.releaseNotes) }));
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', progress: p.percent / 100 }));
  autoUpdater.on('update-downloaded', (i) => set({ status: 'ready', version: i.version, progress: 1, notes: plain(i.releaseNotes) }));
  autoUpdater.on('error', (e) => set({ status: 'error', error: friendly(e) }));

  const check = () => autoUpdater.checkForUpdates().catch((e) => set({ status: 'error', error: friendly(e) }));
  ipcMain.handle('update:check', async () => { await check(); return state; });
  ipcMain.handle('update:install', () => { setImmediate(() => autoUpdater.quitAndInstall(false, true)); return true; });

  app.on('browser-window-created', (_e, w) => { win = w; w.webContents.on('did-finish-load', send); });
  win = getWindow();
  setTimeout(check, 8000);                    // after startup work settles
  setInterval(check, 4 * 60 * 60 * 1000);     // and every 4 hours while open
}

function plain(notes) {
  if (!notes) return null;
  const s = Array.isArray(notes) ? notes.map((n) => n.note).join('\n') : String(notes);
  return s.replace(/<[^>]+>/g, '').trim().slice(0, 600) || null;
}
function friendly(e) {
  const m = String(e && e.message || e);
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|net::/i.test(m)) return 'No internet connection';
  if (/404/.test(m)) return 'No published release found yet';
  return m.split('\n')[0].slice(0, 160);
}

module.exports = { setupUpdater };
