// Folders on this computer where ride files turn up by themselves, such as Zwift's own folder or one that
// a bike computer's app fills through Dropbox. New files are read when the app is open.
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { UserError } from './errors.js';
import { readRideFile } from './rides.js';

const FILE = /\.(fit|tcx|gpx)(\.gz)?$/i, DAYS = 180;
const folders = store => store.getDoc('folders', []);

// Dropbox may have been put on another drive. Its own note says where.
const dropboxFolder = file => readFile(file, 'utf8').then(t => JSON.parse(t).personal?.path ?? null, () => null).catch(() => null);
// Places other programs are known to use. Only the ones that exist are offered.
export async function suggest(store) {
  const home = homedir(), local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), used = new Set(folders(store).map(f => f.path));
  // MyWhoosh from the Microsoft Store writes each ride into its own app folder. Riders' own tools read the same one: https://github.com/JayQueue/MyWhoosh2Garmin
  const apps = path.join(local, 'Packages'), whoosh = (await readdir(apps).catch(() => [])).filter(n => /^MyWhooshTechnologyService\./i.test(n)).map(n => ['MyWhoosh', path.join(apps, n, 'LocalCache', 'Local', 'MyWhoosh', 'Content', 'Data')]);
  const dropbox = await dropboxFolder(path.join(local, 'Dropbox', 'info.json')) ?? path.join(home, 'Dropbox');
  const known = [
    ...whoosh, ['MyWhoosh', path.join(home, 'Library', 'Containers', 'com.whoosh.whooshgame', 'Data', 'Library', 'Application Support', 'Epic', 'MyWhoosh', 'Content', 'Data')],
    ['Zwift', path.join(local, 'Zwift', 'Activities')], ['Zwift, older rides', path.join(home, 'Documents', 'Zwift', 'Activities')], ['Zwift, older rides', path.join(home, 'OneDrive', 'Documents', 'Zwift', 'Activities')],
    ['Wahoo through Dropbox', path.join(dropbox, 'Apps', 'WahooFitness')],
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
// Reads the rides in one folder that haven't been read before.
// `source` is for files that belong to a service. The rest are the rider's own.
export async function read(store, dir, source) {
  const seen = new Set(store.getDoc('folders:seen', [])), now = Date.now(), bad = []; let got = 0;
  try {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (!e.isFile() || !FILE.test(e.name) || /inprogress/i.test(e.name)) continue;
      const file = path.join(dir, e.name), s = await stat(file).catch(() => null), old = s && `${file}|${s.size}`, id = s && `${old}|${Math.round(s.mtimeMs)}`; // MyWhoosh may use one name for every ride
      if (!s || seen.has(id) || seen.has(old) || s.size > 45e6 || now - s.mtimeMs < 6e4 || now - s.mtimeMs > DAYS * 864e5) continue; // the last minute may still be recording
      try { const ride = await readRideFile(await readFile(file), e.name), own = source ? { source, ext: 'usb:' + ride.start } : {}; if (store.addRide({ ...ride, ...own }, { quiet: true }).added) got++; } catch (x) { if (!(x instanceof UserError)) throw x; bad.push(e.name); }
      seen.add(id);
      await new Promise(ok => setImmediate(ok)); // let the page answer between files
    }
  } finally { store.setDoc('folders:seen', [...seen].slice(-5000)); }
  return { got, bad: bad.length };
}
async function look(store) {
  const now = Date.now(); let added = 0;
  for (const f of folders(store)) {
    let got = 0, bad = 0, error = null;
    try { ({ got, bad } = await read(store, f.path)); } catch (x) { error = x.code === 'ENOENT' ? 'This folder has gone.' : 'This folder couldn’t be read.'; }
    added += got;
    store.setDoc('folders', folders(store).map(x => x.path === f.path ? { ...x, checked: now, rides: (x.rides ?? 0) + got, error, bad } : x));
  }
  return added;
}
