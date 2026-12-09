// Money Hub — Electron main process
// Handles storage, network and a disk cache so the app opens instantly and only downloads what changed.
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { setupUpdater } = require('./updater');
const cas = require('./cas');

const ALLOWED_HOSTS = ['portal.amfiindia.com', 'api.mfapi.in', 'query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
const NAV_FRESH_MS = 3 * 3600 * 1000;      // don't re-check a fund more than every 3 hours
const SCHEMES_FRESH_MS = 7 * 86400 * 1000; // full fund list refreshed weekly

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'portfolio.json');
const cacheDir = () => path.join(dataDir(), 'cache');
const navFile = (code) => path.join(cacheDir(), `nav-${String(code).replace(/\D/g, '')}.json`);

let win;
function showWin() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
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
  const hidden = process.argv.includes('--hidden');
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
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

async function getText(url, timeout = 45000) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(u.hostname)) throw new Error('Blocked host: ' + u.hostname);
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 MoneyHub' }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.text();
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

// AMFI's daily NAV file maps every ISIN to its scheme code. Cached weekly.
let isinMem = null;
async function isinMap() {
  const file = path.join(cacheDir(), 'isin.json');
  if (!isinMem) isinMem = await readJSON(file);
  if (isinMem && Date.now() - isinMem.fetchedAt < SCHEMES_FRESH_MS) return isinMem.map;
  try {
    const txt = await getText('https://portal.amfiindia.com/spages/NAVAll.txt');
    const map = {};
    for (const line of txt.split(/\r?\n/)) {
      const p = line.split(';');
      if (p.length < 6 || !/^\d+$/.test(p[0])) continue;
      for (const isin of [p[1], p[2]]) if (/^INF[A-Z0-9]{9}$/.test((isin || '').trim())) map[isin.trim()] = [p[0], p[3].trim()];
    }
    isinMem = { map, fetchedAt: Date.now() };
    await writeJSON(file, isinMem);
  } catch (e) { if (!isinMem) throw e; }
  return isinMem.map;
}

// Fallback when an ISIN isn't in AMFI's file (e.g. merged schemes): best name match in the fund list.
const words = (s) => s.toLowerCase().replace(/[^a-z0-9& ]/g, ' ').split(/\s+/).filter((w) => w && !['fund', 'plan', 'option', 'the', 'of', 'mutual'].includes(w));
function nameMatch(name, list) {
  const want = new Set(words(name));
  const direct = /direct/i.test(name), growth = !/idcw|dividend/i.test(name);
  let best = null, bestScore = 0;
  for (const [code, n] of list) {
    if (/direct/i.test(n) !== direct || (!/idcw|dividend/i.test(n)) !== growth) continue;
    const have = words(n);
    const hit = have.filter((w) => want.has(w)).length;
    const score = hit / Math.max(want.size, have.length);
    if (score > bestScore) { bestScore = score; best = [code, n]; }
  }
  return bestScore >= 0.6 ? best : null;
}

ipcMain.handle('cas:pick', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Choose your CAS PDF (CAMS / KFintech)', filters: [{ name: 'PDF', extensions: ['pdf'] }], properties: ['openFile'],
  });
  return canceled || !filePaths.length ? null : { path: filePaths[0], name: path.basename(filePaths[0]) };
});
ipcMain.handle('cas:parse', async (_e, file, password) => {
  let lines;
  try { lines = await cas.pdfLines(await fsp.readFile(file), password); }
  catch (e) { return { error: e.code || 'unreadable', message: e.message }; }
  const parsed = cas.parseCAS(lines);
  let map = {}, list = [];
  try { map = await isinMap(); } catch { parsed.warnings.push("Couldn't download AMFI's ISIN list, so funds were matched by name. Check the matches below."); }
  try { list = await schemeList(); } catch { /* offline */ }
  for (const f of parsed.funds) {
    const m = map[f.isin] || nameMatch(f.name, list);
    if (m) { f.schemeCode = m[0]; f.schemeName = m[1]; f.matchedBy = map[f.isin] ? 'isin' : 'name'; }
  }
  return parsed;
});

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
ipcMain.handle('app:show', () => showWin());
ipcMain.handle('app:login', (_e, on) => {
  if (typeof on === 'boolean' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  return app.isPackaged ? app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin : false;
});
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
ipcMain.handle('file:saveText', async (_e, name, content, ext = 'csv', bom = true) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save', defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (canceled || !filePath) return false;
  await fsp.writeFile(filePath, (bom ? '\ufeff' : '') + content, 'utf8'); // BOM so Excel reads ₹ correctly; calendar files must not have one
  return filePath;
});
// ---------- automatic backups ----------
const BACKUP_RE = /^money-hub-(\d{4}-\d{2}-\d{2})(?:-(safety)-(\d{6}))?\.json$/;
const defaultBackupDir = () => path.join(app.getPath('documents'), 'Money Hub Backups');
ipcMain.handle('backup:defaultDir', () => defaultBackupDir());
ipcMain.handle('backup:chooseDir', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Choose a folder for backups (a OneDrive or Google Drive folder keeps a copy off this laptop)', properties: ['openDirectory', 'createDirectory'] });
  return canceled || !filePaths.length ? null : filePaths[0];
});
ipcMain.handle('backup:run', async (_e, data, dir, keep = 30, day, safety = false) => {
  dir = dir || defaultBackupDir();
  await fsp.mkdir(dir, { recursive: true });
  const d = new Date();
  day = day || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // local date, not UTC
  const hms = `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  const file = path.join(dir, safety ? `money-hub-${day}-safety-${hms}.json` : `money-hub-${day}.json`);
  await fsp.writeFile(file, JSON.stringify(data), 'utf8');
  // keep the newest daily copies and the newest 10 safety copies; only ever touches files this app created
  const all = (await fsp.readdir(dir)).filter((f) => BACKUP_RE.test(f)).sort().reverse();
  const daily = all.filter((f) => !f.includes('-safety-')), safe = all.filter((f) => f.includes('-safety-'));
  for (const old of [...daily.slice(keep), ...safe.slice(10)]) await fsp.unlink(path.join(dir, old)).catch(() => {});
  return { file, day };
});
ipcMain.handle('backup:list', async (_e, dir) => {
  dir = dir || defaultBackupDir();
  try {
    const names = (await fsp.readdir(dir)).filter((f) => BACKUP_RE.test(f)).sort().reverse();
    return await Promise.all(names.map(async (n) => { const m = n.match(BACKUP_RE); return { name: n, day: m[1], safety: !!m[2], time: m[3] ? `${m[3].slice(0, 2)}:${m[3].slice(2, 4)}` : null, path: path.join(dir, n), bytes: (await fsp.stat(path.join(dir, n))).size }; }));
  } catch { return []; }
});
ipcMain.handle('backup:read', async (_e, file, dir) => {
  dir = path.resolve(dir || defaultBackupDir());
  const full = path.resolve(file);
  if (path.dirname(full) !== dir || !BACKUP_RE.test(path.basename(full))) throw new Error('Not a Money Hub backup in the backup folder');
  const data = JSON.parse(await fsp.readFile(full, 'utf8'));
  if (!data || typeof data !== 'object' || ['mfTx', 'sips', 'stocks', 'others'].some((k) => data[k] != null && !Array.isArray(data[k]))) throw new Error('Backup file is damaged');
  return data;
});
ipcMain.handle('backup:openDir', async (_e, dir) => { dir = dir || defaultBackupDir(); await fsp.mkdir(dir, { recursive: true }); shell.openPath(dir); });

// Render an HTML document to PDF (for the family info sheet) and let the user save it.
ipcMain.handle('file:savePdf', async (_e, html, name) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save PDF', defaultPath: name, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled || !filePath) return false;
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
    await fsp.writeFile(filePath, pdf);
    return filePath;
  } finally { w.destroy(); }
});
ipcMain.handle('file:openText', async (_e, title, exts = ['csv']) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title, filters: [{ name: exts.join(', ').toUpperCase(), extensions: exts }], properties: ['openFile'] });
  if (canceled || !filePaths.length) return null;
  const st = await fsp.stat(filePaths[0]);
  if (st.size > 20 * 1024 * 1024) throw new Error('File is too large');
  return { name: path.basename(filePaths[0]), text: (await fsp.readFile(filePaths[0], 'utf8')).replace(/^\ufeff/, '') };
});
ipcMain.handle('mf:isinLookup', async (_e, isins) => {
  let map = {};
  try { map = await isinMap(); } catch { return {}; }
  return Object.fromEntries(isins.filter((i) => map[i]).map((i) => [i, map[i]]));
});
ipcMain.handle('data:openFolder', async () => { await fsp.mkdir(dataDir(), { recursive: true }); shell.openPath(dataDir()); });

// Only one copy of the app at a time (needed so an update can replace the running app cleanly).
app.setAppUserModelId('in.nithelan.moneyhub'); // needed for Windows notifications
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWin());
  app.whenReady().then(() => { createWindow(); setupUpdater(() => win); });
}
app.on('window-all-closed', () => app.quit());
