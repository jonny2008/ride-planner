// Folders on this computer where ride files turn up by themselves, such as Zwift's own folder or one that
// a bike computer's app fills through Dropbox. New files are read when the app is open.
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { UserError } from './errors.js';
import { readRideFile } from './rides.js';

const FILE = /\.(fit|tcx|gpx)(\.gz)?$/i, DAYS = 180;
const folders = store => store.getDoc('folders', []);

// Places other programs are known to use. Only the ones that exist are offered.
export async function suggest(store) {
  const home = homedir(), local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), used = new Set(folders(store).map(f => f.path));
  const known = [
    ['Zwift', path.join(local, 'Zwift', 'Activities')], ['Zwift, older rides', path.join(home, 'Documents', 'Zwift', 'Activities')], ['Zwift, older rides', path.join(home, 'OneDrive', 'Documents', 'Zwift', 'Activities')],
    ['Wahoo through Dropbox', path.join(home, 'Dropbox', 'Apps', 'WahooFitness')],
  ];
  const found = await Promise.all(known.map(([, p]) => stat(p).then(s => s.isDirectory(), () => false)));
  return known.filter((k, i) => found[i] && !used.has(k[1])).map(([name, p]) => ({ name, path: p }));
}
export async function add(store, given) {
  const p = path.normalize(String(given ?? '').trim().replace(/^"(.*)"$/, '$1')); // Windows copies paths with quotes round them
  if (!path.isAbsolute(p)) throw new UserError('Paste the full path of the folder, such as C:\\Users\\you\\Documents\\Rides.');
  if (!await stat(p).then(s => s.isDirectory(), () => false)) throw new UserError('That folder couldn’t be found on this computer.');
  if (folders(store).some(f => f.path === p)) throw new UserError('That folder is already being watched.');
  if (folders(store).length >= 8) throw new UserError('That is the most folders you can add.');
  store.setDoc('folders', [...folders(store), { path: p }]);
}
export const remove = (store, p) => store.setDoc('folders', folders(store).filter(f => f.path !== p));

let scanning = null;
export const scan = store => scanning ??= look(store).finally(() => { scanning = null; });
async function look(store) {
  const seen = new Set(store.getDoc('folders:seen', [])), now = Date.now(); let added = 0;
  for (const f of folders(store)) {
    let got = 0, error = null; const bad = [];
    try {
      for (const e of await readdir(f.path, { withFileTypes: true })) {
        if (!e.isFile() || !FILE.test(e.name) || /inprogress/i.test(e.name)) continue;
        const file = path.join(f.path, e.name), s = await stat(file).catch(() => null), id = s && `${file}|${s.size}`;
        if (!s || seen.has(id) || s.size > 45e6 || now - s.mtimeMs < 6e4 || now - s.mtimeMs > DAYS * 864e5) continue; // the last minute may still be recording
        try { if (store.addRide(await readRideFile(await readFile(file), e.name), { quiet: true }).added) got++; } catch (x) { if (!(x instanceof UserError)) throw x; bad.push(e.name); }
        seen.add(id);
        await new Promise(ok => setImmediate(ok)); // let the page answer between files
      }
    } catch (x) { error = x.code === 'ENOENT' ? 'This folder has gone.' : 'This folder couldn’t be read.'; }
    added += got;
    store.setDoc('folders', folders(store).map(x => x.path === f.path ? { ...x, checked: now, rides: (x.rides ?? 0) + got, error, bad: bad.length ? bad.length : 0 } : x));
  }
  store.setDoc('folders:seen', [...seen].slice(-5000));
  return added;
}
