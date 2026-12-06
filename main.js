// Money Hub — Electron main process
// Handles storage, network and a disk cache so the app opens instantly and only downloads what changed.
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { setupUpdater } = require('./updater');

const ALLOWED_HOSTS = ['api.mfapi.in', 'query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
const NAV_FRESH_MS = 3 * 3600 * 1000;      // don't re-check a fund more than every 3 hours
const SCHEMES_FRESH_MS = 7 * 86400 * 1000; // full fund list refreshed weekly

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'portfolio.json');
const cacheDir = () => path.join(dataDir(), 'cache');
const navFile = (code) => path.join(cacheDir(), `nav-${String(code).replace(/\D/g, '')}.json`);

let win;
function createWindow() {
  const saved = readJSONSync(dataFile());
  const theme = saved?.settings?.theme || 'light';
  nativeTheme.themeSource = theme === 'system' ? 'system' : theme;
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 1080, minHeight: 680,
    show: false,
    backgroundColor: dark ? '#141517' : '#f4f3ef',
    title: 'Money Hub',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile('index.html');
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function readJSONSync(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
async function readJSON(file) { try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; } }
async function writeJSON(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(data));
  await fsp.rename(tmp, file);
}

async function getJSON(url, timeout = 15000) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(u.hostname)) throw new Error('Blocked host: ' + u.hostname);
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 MoneyHub' }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

// "dd-mm-yyyy" -> "yyyy-mm-dd"
const iso = (d) => { const [a, b, c] = d.split('-'); return `${c}-${b}-${a}`; };
const compact = (data) => data.map((r) => [iso(r.date), parseFloat(r.nav)]).filter((r) => r[1] > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const daysBetween = (a, b) => (new Date(b) - new Date(a)) / 86400000;

// NAV history with a disk cache. Uses the tiny /latest endpoint for daily top-ups
// and only downloads the full history the first time (or after a long gap).
async function navHistory(code, { force = false, cacheOnly = false } = {}) {
  const file = navFile(code);
  const cached = await readJSON(file);
  if (cacheOnly) return cached;
  if (cached && !force && Date.now() - cached.fetchedAt < NAV_FRESH_MS) return cached;

  if (cached && cached.hist.length) {
    try {
      const latest = await getJSON(`https://api.mfapi.in/mf/${code}/latest`, 10000);
      const row = latest?.data?.[0];
      if (row) {
        const [d, nav] = [iso(row.date), parseFloat(row.nav)];
        const last = cached.hist[cached.hist.length - 1][0];
        if (d <= last) { cached.fetchedAt = Date.now(); await writeJSON(file, cached); return cached; }
        // one new trading day (allowing for weekends/holidays): just append it
        if (daysBetween(last, d) <= 4) {
          cached.hist.push([d, nav]); cached.fetchedAt = Date.now(); await writeJSON(file, cached); return cached;
        }
      }
    } catch { /* fall through to full download */ }
  }
  try {
    const full = await getJSON(`https://api.mfapi.in/mf/${code}`, 30000);
    const out = { code: String(code), meta: { name: full.meta?.scheme_name, category: full.meta?.scheme_category || '', house: full.meta?.fund_house || '' }, hist: compact(full.data || []), fetchedAt: Date.now() };
    if (!out.hist.length) throw new Error('No NAV data');
    await writeJSON(file, out);
    return out;
  } catch (e) {
    if (cached) return { ...cached, stale: true };
    throw e;
  }
}

// Whole AMFI scheme list (~40k funds), cached so search is instant and works offline.
let schemesMem = null;
async function schemeList(force = false) {
  const file = path.join(cacheDir(), 'schemes.json');
  if (!schemesMem) schemesMem = await readJSON(file);
  if (schemesMem && !force && Date.now() - schemesMem.fetchedAt < SCHEMES_FRESH_MS) return schemesMem.list;
  try {
    const raw = await getJSON('https://api.mfapi.in/mf', 45000);
    schemesMem = { list: raw.map((r) => [String(r.schemeCode), r.schemeName]), fetchedAt: Date.now() };
    await writeJSON(file, schemesMem);
  } catch (e) {
    if (!schemesMem) throw e;
  }
  return schemesMem.list;
}

ipcMain.handle('data:load', async () => readJSON(dataFile()));
ipcMain.handle('data:save', async (_e, data) => {
  const file = dataFile();
  if (fs.existsSync(file)) await fsp.copyFile(file, file + '.bak');
  await writeJSON(file, data);
  return true;
});
ipcMain.handle('mf:history', (_e, code, opts) => navHistory(code, opts));
ipcMain.handle('mf:schemes', (_e, force) => schemeList(force));
ipcMain.handle('net:json', (_e, url) => getJSON(url));
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('theme:set', (_e, t) => { nativeTheme.themeSource = t; return nativeTheme.shouldUseDarkColors; });

ipcMain.handle('backup:export', async (_e, data) => {
  const stamp = new Date().toISOString().slice(0, 10);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export backup', defaultPath: `money-hub-backup-${stamp}.json`, filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePath) return false;
  await fsp.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
  return filePath;
});
ipcMain.handle('backup:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Import backup', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths.length) return null;
  return JSON.parse(await fsp.readFile(filePaths[0], 'utf8'));
});
ipcMain.handle('data:openFolder', async () => { await fsp.mkdir(dataDir(), { recursive: true }); shell.openPath(dataDir()); });

// Only one copy of the app at a time (needed so an update can replace the running app cleanly).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { createWindow(); setupUpdater(() => win); });
}
app.on('window-all-closed', () => app.quit());
