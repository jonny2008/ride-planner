// Automatic updates. New versions are GitHub releases, downloaded quietly and put in when the app closes.
// The code's repository is private, so the app can only read its releases with a key the owner gives it.
// The key is never part of the app. Without one it looks for a public downloads repository instead.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import updater from 'electron-updater';

const OWNER = 'jonny2008', PRIVATE = 'ride-planner', PUBLIC = 'ride-planner-downloads', EVERY = 4 * 36e5;

export function createUpdates(tell) {
  const { autoUpdater } = updater, file = path.join(app.getPath('userData'), 'update-key');
  let state = { version: app.getVersion(), status: 'idle', next: null, percent: 0, error: null };
  const set = more => { state = { ...state, ...more }; tell(view()); };
  const readKey = () => { try { return safeStorage.decryptString(readFileSync(file)); } catch { return null; } };
  const view = () => ({ ...state, key: existsSync(file) });

  autoUpdater.logger = null;
  autoUpdater.autoDownload = autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', i => set({ status: 'downloading', next: i.version, percent: 0 }));
  autoUpdater.on('download-progress', p => set({ percent: Math.round(p.percent) }));
  autoUpdater.on('update-not-available', () => set({ status: 'latest', checked: Date.now() }));
  autoUpdater.on('update-downloaded', i => set({ status: 'ready', next: i.version }));

  function aim() {
    const test = process.env.RIDE_PLANNER_UPDATE_URL, key = readKey();
    if (/^http:\/\/127\.0\.0\.1:\d+$/.test(test ?? '')) autoUpdater.setFeedURL({ provider: 'generic', url: test }); // only for scripts/windows-check.mjs
    else autoUpdater.setFeedURL({ provider: 'github', owner: OWNER, repo: key ? PRIVATE : PUBLIC, ...(key ? { private: true, token: key } : {}) });
    return !!(test || key);
  }
  async function check() {
    if (!app.isPackaged || ['checking', 'downloading', 'ready'].includes(state.status)) return view();
    const keyed = aim();
    set({ status: 'checking', error: null });
    try { await autoUpdater.checkForUpdates(); } catch (e) {
      const code = e?.statusCode ?? +(/\b(40[134])\b/.exec(e?.message)?.[1] ?? 0);
      if (!keyed && code) set({ status: 'off' });
      else set({ status: 'error', error: code === 401 || code === 403 || code === 404 ? 'GitHub didn’t accept the update key, or it has expired. Make a new one.' : 'Updates couldn’t be checked. The app will try again later.' });
    }
    return view();
  }
  return {
    view, check,
    start() { check(); setInterval(check, EVERY).unref?.(); },
    setKey(key) {
      const k = typeof key === 'string' ? key.trim() : '';
      if (!k) rmSync(file, { force: true });
      else if (!/^github_pat_\w{20,}$/.test(k)) return { ...view(), refused: 'That isn’t a fine-grained GitHub key. Those start with github_pat_.' };
      else if (!safeStorage.isEncryptionAvailable()) return { ...view(), refused: 'This computer can’t store the key safely, so it wasn’t saved.' };
      else writeFileSync(file, safeStorage.encryptString(k), { mode: 0o600 });
      return check();
    },
    restart() { if (state.status === 'ready') autoUpdater.quitAndInstall(true, true); },
  };
}
