// A Garmin plugged in by USB, when it shows up as a drive. Most bike computers do. Newer watches don't, so for those the rider copies the file.
// Its model name is read, and its rides when the rider asks for them.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { UserError } from './errors.js';
import { FILE } from './name.js';

const OURS = new RegExp(`^(${FILE}|RidePlanner)-\\d{8}\\.fit$`, 'i'); // the second is from versions up to 0.7.0
const list = dir => readdir(dir).catch(() => []);
async function drives() {
  if (process.env.RIDE_PLANNER_DRIVES) return process.env.RIDE_PLANNER_DRIVES.split(path.delimiter);
  if (process.platform === 'win32') return [...'DEFGHIJKLMNOPQRSTUVWXYZ'].map(l => l + ':\\');
  if (process.platform === 'darwin') return (await list('/Volumes')).map(n => '/Volumes/' + n);
  const out = [];
  for (const base of ['/media', '/run/media']) for (const user of await list(base)) for (const n of await list(path.join(base, user))) out.push(path.join(base, user, n));
  return out;
}
async function look(drive) {
  const folder = (await list(drive)).find(n => /^garmin$/i.test(n));
  if (!folder) return null;
  const dir = path.join(drive, folder), files = await list(dir), about = files.find(n => /^garmindevice\.xml$/i.test(n));
  if (!about) return null; // a folder that only happens to have the name
  const xml = await readFile(path.join(dir, about), 'utf8').catch(() => ''), name = /<Description>([^<]{1,60})<\/Description>/.exec(xml)?.[1].trim();
  return { dir, name: name ? (/garmin/i.test(name) ? name : 'Garmin ' + name) : 'Garmin', inbox: files.find(n => /^newfiles$/i.test(n)), workouts: files.find(n => /^workouts$/i.test(n)), rides: files.filter(n => /^activit(y|ies)$/i.test(n)).map(n => path.join(dir, n)) };
}
// A drive that has gone to sleep or is on a network may never answer, so nobody waits for it.
const soon = p => { let t; return Promise.race([p.catch(() => null), new Promise(ok => { t = setTimeout(ok, 3000, null); })]).finally(() => clearTimeout(t)); };
export const find = async () => (await Promise.all((await drives()).map(d => soon(look(d))))).filter(Boolean);

// The device takes new workouts from its NewFiles folder when it is unplugged. Sessions this app put there before are replaced, and nothing else is touched.
export async function put(device, files) {
  const to = path.join(device.dir, device.inbox ?? device.workouts ?? 'NewFiles');
  try {
    await mkdir(to, { recursive: true });
    for (const dir of [device.inbox, device.workouts].filter(Boolean)) for (const n of await list(path.join(device.dir, dir))) if (OURS.test(n)) await rm(path.join(device.dir, dir, n));
    for (const [name, bytes] of files) await writeFile(path.join(to, name), bytes);
  } catch (e) { throw new UserError(e.code === 'ENOSPC' ? `${device.name} is full. Remove some old workouts from it first.` : `${device.name} couldn’t be written to. Unplug it, plug it in again and retry.`, 502); }
}
