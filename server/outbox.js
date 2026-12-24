// Puts the sessions that are left this week and next where the rider's other apps and devices can pick them up.
// Zwift reads its workouts from a folder on this computer, so they go straight in. For the rest they go into one tidy folder,
// ready to be copied across or uploaded. Files put there before are replaced, and nothing else is touched.
import { spawn } from 'node:child_process';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { KINDS } from '../shared/engine.js';
import { UserError } from './errors.js';
import { zwoFor } from './files.js';
import { fileName, fitFor } from './fit.js';
import { FILE, NAME } from './name.js';
import { planFor } from './plan-file.js';

const isFolder = p => stat(p).then(s => s.isDirectory(), () => false), list = p => readdir(p, { withFileTypes: true }).catch(() => []);
const zwo = opts => d => [`${FILE} ${d.date} ${KINDS[d.kind].name}.zwo`, zwoFor(d, opts)];
const TO = {
  wahoo: { name: 'Wahoo', folder: 'Wahoo ACE, BOLT 3, ROAM 3', make: (d, now) => [fileName(d), fitFor(d, 'power', now)] },
  'wahoo-older': { name: 'Wahoo', folder: 'Wahoo ELEMNT, older BOLT and ROAM', make: d => [fileName(d).replace(/fit$/, 'plan'), planFor(d)] },
  mywhoosh: { name: 'MyWhoosh', folder: 'MyWhoosh', make: zwo({ flat: true }) },
  zwift: { name: 'Zwift', make: zwo() },
};
export const known = to => Object.hasOwn(TO, to);
export const nameOf = to => TO[to].name;

// Since February 2026 Zwift keeps its files in AppData, before that in Documents. Each account has a folder with its number, and the one used last is this rider's.
export async function zwiftFolder() {
  const home = homedir(), local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
  const bases = process.env.RIDE_PLANNER_ZWIFT ? [process.env.RIDE_PLANNER_ZWIFT] : [path.join(local, 'Zwift'), path.join(home, 'Documents', 'Zwift'), path.join(home, 'OneDrive', 'Documents', 'Zwift')];
  for (const base of bases) {
    const dirs = (await list(path.join(base, 'Workouts'))).filter(e => e.isDirectory() && /^\d+$/.test(e.name)).map(e => path.join(base, 'Workouts', e.name));
    const aged = await Promise.all(dirs.map(async d => [d, (await stat(d)).mtimeMs]));
    if (aged.length) return aged.sort((a, b) => b[1] - a[1])[0][0];
  }
  return null;
}
async function base() {
  if (process.env.RIDE_PLANNER_OUTBOX) return process.env.RIDE_PLANNER_OUTBOX;
  const downloads = path.join(homedir(), 'Downloads'); // where a browser starts looking when it asks for a file
  return path.join(await isFolder(downloads) ? downloads : homedir(), `${NAME} sessions`);
}

const OURS = new RegExp(`^${FILE}(-\\d{8}\\.(fit|plan)| \\d{4}-\\d\\d-\\d\\d .*\\.zwo)$`);
export async function put(to, days, now) {
  const t = TO[to], dir = to === 'zwift' ? await zwiftFolder() : path.join(await base(), t.folder);
  if (!dir) throw new UserError('Zwift’s workout folder wasn’t found on this computer. Open Zwift and make a custom workout there once, then try again.', 404);
  const files = days.map(d => t.make(d, now)); // made first, so a fault here leaves the old ones alone
  try {
    await mkdir(dir, { recursive: true });
    for (const e of await list(dir)) if (e.isFile() && OURS.test(e.name)) await rm(path.join(dir, e.name));
    for (const [name, data] of files) await writeFile(path.join(dir, name), data);
  } catch (e) { throw new UserError(e.code === 'ENOSPC' ? 'This computer’s disk is full.' : `The files couldn’t be saved in ${dir}.`, 500); }
  return dir;
}
// Opens the folder in File Explorer or Finder. The path is always one from put(), never something typed.
export function reveal(dir) {
  const p = spawn({ win32: 'explorer.exe', darwin: 'open' }[process.platform] ?? 'xdg-open', [dir], { detached: true, stdio: 'ignore' });
  p.on('error', () => {}); p.unref();
}
