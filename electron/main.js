// The Windows app: one window around the server in electron/server.js.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, screen, session, shell, utilityProcess } from 'electron';
import { PORT } from '../server/start.js';
import { NAME, TESTERS } from '../server/name.js';
import { dataDir } from '../server/store.js';
import { createUpdates } from './updates.js';

const here = path.dirname(fileURLToPath(import.meta.url)), BAR = 36;
app.setPath('userData', path.join(dataDir(), 'window')); // beside the rider's data, which stays where earlier versions kept it
app.commandLine.appendSwitch('disable-component-update'); // nothing in the app needs Chromium's extra downloads
app.setAppUserModelId('app.rideplanner.desktop');

let win, child, origin, updates, quitting = false;
const colours = () => nativeTheme.shouldUseDarkColors ? { bar: '#131e1b', ink: '#e3eee9', page: '#0e1614' } : { bar: '#f0f5f2', ink: '#17453b', page: '#fbfcfb' };
const overlay = () => ({ color: colours().bar, symbolColor: colours().ink, height: BAR });

function launch(port) {
  return new Promise((ok, no) => {
    const p = utilityProcess.fork(path.join(here, 'server.js'), [], { serviceName: `${NAME} data` });
    p.once('message', m => { if (m.port) { child = p; ok(m.port); } else { p.kill(); no(Object.assign(new Error(String(m.error)), { code: m.error })); } });
    p.on('exit', code => { if (p !== child || quitting) return; dialog.showErrorBox(`${NAME} stopped`, `Something went wrong (${code}). Your data is safe. Open the app again.`); quitting = true; app.exit(1); });
    p.postMessage({ port });
  });
}
// Versions before 0.4.0, called Ride Planner, ran in a black window with a browser tab. Two copies must not use the same data at once.
async function startServer() {
  for (;;) {
    try { return await launch(PORT); } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
    const page = await fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(3000) }).then(r => r.text(), () => '');
    if (!['Ride Planner', NAME].some(n => page.toLowerCase().includes(`<title>${n.toLowerCase()}</title>`))) return launch(0); // another program has that port
    const { response } = await dialog.showMessageBox({ type: 'info', title: NAME, message: `An older version of ${NAME} is still running`, detail: 'Close its black window, then choose Try again. Your plan and settings carry over.', buttons: ['Try again', 'Quit'], cancelId: 1 });
    if (response === 1) return null;
  }
}

const boundsFile = () => path.join(app.getPath('userData'), 'window.json');
function savedBounds() {
  try {
    const b = JSON.parse(readFileSync(boundsFile(), 'utf8')), a = screen.getDisplayMatching(b).workArea;
    if (b.width >= 480 && b.height >= 400 && b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80) return b;
  } catch { /* first run */ }
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width: Math.min(1440, Math.round(width * .9)), height: Math.min(940, Math.round(height * .92)) };
}
function openWindow() {
  const { max, ...bounds } = savedBounds();
  win = new BrowserWindow({
    ...bounds, minWidth: 480, minHeight: 400, show: false, title: NAME, backgroundColor: colours().page, titleBarStyle: 'hidden', titleBarOverlay: overlay(),
    webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, spellcheck: false },
  });
  win.once('ready-to-show', () => { if (max) win.maximize(); win.show(); });
  win.on('close', () => { try { writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() })); } catch { /* not worth stopping for */ } });
  // Only the app itself is shown in this window. Everything else opens in the rider's own browser.
  const outside = url => { if (/^https:\/\//.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => { if (new URL(e.url).origin !== origin) { e.preventDefault(); outside(e.url); } });
  win.loadURL(origin);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', e => { // let the data file close properly before leaving
    if (!child) return;
    e.preventDefault();
    const p = child, leave = () => { if (child) { child = null; app.quit(); } };
    p.once('exit', leave); setTimeout(leave, 2000); p.postMessage({ stop: true });
  });
  nativeTheme.on('updated', () => win?.setTitleBarOverlay(overlay()));
  app.whenReady().then(ready); // not awaited here, because Electron isn't ready until this file has finished loading
}
async function ready() {
  mkdirSync(app.getPath('userData'), { recursive: true });
  session.defaultSession.setPermissionRequestHandler((w, permission, answer) => answer(['clipboard-sanitized-write', 'screen-wake-lock'].includes(permission)));
  // No menu is drawn, but this keeps the usual keys for copying and zooming.
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }, { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'CommandOrControl+=', visible: false }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] }, { label: 'Window', submenu: [{ role: 'close' }] }]));
  try {
    const port = await startServer();
    if (port) {
      origin = `http://127.0.0.1:${port}`;
      updates = createUpdates(state => win?.webContents.send('updates', state));
      const own = f => (e, ...a) => { if (new URL(e.senderFrame.url).origin !== origin) throw new Error('Not allowed'); return f(...a); };
      ipcMain.handle('updates', own(() => updates.view()));
      ipcMain.handle('updates:check', own(() => updates.check()));
      ipcMain.handle('updates:restart', own(() => updates.restart()));
      ipcMain.handle('updates:key', own(k => updates.setKey(k)));
      openWindow();
      if (!TESTERS) updates.start(); // a tester's copy must not turn into the owner's
    } else app.quit();
  } catch (e) { dialog.showErrorBox(`${NAME} couldn’t start`, `${e.message}\n\nYour data is in ${dataDir()}`); app.quit(); }
}
