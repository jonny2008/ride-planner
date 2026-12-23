// On a throwaway Windows machine: installs the newest released version (dist-prev), lets it update itself to the new build (dist), uses that,
// lets it update to a pretend next version (dist-next) and removes it, checking that nothing was lost.
// Run by .github/workflows/windows.yml. It uses this computer's real data folder, so it refuses to run anywhere else.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { applyChanges } from '../server/change.js';
import { NAME } from '../server/name.js';
import { dataDir, freshState, openStore } from '../server/store.js';

assert.ok(process.env.GITHUB_ACTIONS && process.platform === 'win32', 'This only runs on GitHub’s Windows machines');
const OUT = 'check', DEBUG = 9333, file = path.join(dataDir(), 'planner.db');
mkdirSync(OUT, { recursive: true });
const say = m => console.log(`- ${m}`);
const powershell = c => execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim();
const until = async (what, f, seconds = 60) => { let last; for (let i = 0; i < seconds * 2; i++) { try { const r = await f(); if (r) return r; } catch (e) { last = e; } await wait(500); } throw new Error(`Gave up waiting for ${what}. ${last ?? ''}`); };
const desktop = name => powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save((Join-Path (Resolve-Path '${OUT}') '${name}.png'))`);

// 1. A made-up rider who already used the version with the black window.
const store = openStore(file), before = applyChanges(freshState(), [{ op: 'profile', ftp: 243 }, { op: 'add_goal', type: 'hours', target: 7 }, { op: 'finish_setup' }], { today: new Date().toISOString().slice(0, 10) }).state;
store.setDoc('state', before); store.setDoc('marker', 'kept'); store.close();
say(`Made-up data put in ${file}`);

// 2. Install the released version the way a double-click would, without the progress bar.
const setup = readdirSync('dist-prev').find(f => /-Setup-.*\.exe$/.test(f));
execFileSync(path.resolve('dist-prev', setup), ['/S'], { stdio: 'inherit' });
// Up to 0.7.0 the app was called Ride Planner. Its folder keeps that name, so an update has to replace it there, not sit beside it.
const folder = path.join(process.env.LOCALAPPDATA, 'Programs', 'ride-planner'), menus = ['Desktop', 'Programs'].map(f => powershell(`[Environment]::GetFolderPath('${f}')`));
const apps = () => readdirSync(folder).filter(f => /\.exe$/.test(f) && !/^Uninstall /.test(f)), links = dir => readdirSync(dir).filter(f => /^(Ride Planner|LegRoom)\.lnk$/i.test(f) || f === `${NAME}.lnk`);
let exe = path.join(folder, await until('the installed app', () => apps()[0]));
const version = () => existsSync(exe) ? powershell(`(Get-Item '${exe}').VersionInfo.ProductVersion`) : ''; // missing for a moment during an update
const first = version();
say(`Installed ${first} at ${exe}`);
assert.ok(!readdirSync('dist').some(f => f.endsWith(`-${first}.exe`)), `Version ${first} is already out. Raise it in package.json first.`);
for (const m of menus) assert.equal(links(m).length, 1, `shortcut in ${m}`);
say('Shortcuts are on the desktop and in the Start menu');

// 3. Open it, with the new build waiting on a local address.
let next = 'dist';
const feed = createServer((req, res) => { const f = path.join(next, path.basename(decodeURIComponent(req.url.split('?')[0]))); if (existsSync(f)) createReadStream(f).pipe(res); else res.writeHead(404).end(); }).listen(0, '127.0.0.1');
await new Promise(ok => feed.on('listening', ok));
const run = extra => spawn(exe, [`--remote-debugging-port=${DEBUG}`, '--remote-allow-origins=*'], { detached: true, stdio: 'ignore', env: { ...process.env, ...extra } }).unref();
async function page() {
  const target = await until('the window', async () => (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:4780')));
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(); let id = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
  const send = (method, params = {}) => new Promise(ok => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); });
  return {
    close: () => ws.close(),
    async js(expression) { const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value; },
    async shot(name) { const { result } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(result.data, 'base64')); },
  };
}
const start = async () => { run({ RIDE_PLANNER_UPDATE_URL: `http://127.0.0.1:${feed.address().port}` }); const p = await page(); await until('the plan', () => p.js(`document.body.dataset.view === 'plan' && document.querySelector('h1').textContent.length > 3`)); return p; };
const kept = async p => assert.equal(await p.js(`fetch('/api/view').then(r => r.json()).then(v => v.profile.ftp)`), 243);
// It finds, downloads and puts in the next version by itself, reopens, and closes when asked.
async function update(p, name) {
  await p.js(`location.hash = 'settings'`); await wait(800); await p.js(`document.getElementById('app').scrollIntoView()`);
  const was = version(), ready = await until('the update', () => p.js(`desktop.updates().then(u => u.status === 'ready' && u.next)`), 180);
  await wait(500); await p.shot(name);
  say(`${was} downloaded ${ready} without being asked`);
  await p.js(`document.getElementById('u-ready').click()`); p.close();
  exe = path.join(folder, `${NAME}.exe`);
  await until('the new version', () => version() !== was && version().startsWith(ready), 120);
  await until('the new version to open by itself', async () => (await fetch('http://127.0.0.1:4780/')).ok, 90);
  await wait(3000); desktop(`${name}-opened`);
  const running = `Get-Process '${NAME}' -ErrorAction SilentlyContinue`;
  powershell(`${running} | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.CloseMainWindow() } | Out-Null`);
  await until('it to close', () => powershell(`(${running} | Measure-Object).Count`) === '0');
  say(`It is now ${version()}. It reopened by itself, and closed when asked`);
}
let p = await start(); await kept(p);
say('It opened on the plan, not on setup, with the earlier FTP and goal');
await update(p, '1-released');
assert.deepEqual(apps(), [`${NAME}.exe`]); for (const m of menus) assert.deepEqual(links(m), [`${NAME}.lnk`]);
say(`Only ${NAME} is left, with its shortcuts`);

// 4. Use the new build.
next = 'dist-next'; p = await start(); await kept(p);
assert.equal(await p.js(`document.title`), NAME);
assert.equal(await p.js(`document.fonts.ready.then(() => [...document.fonts].some(f => f.status === 'loaded'))`), true, 'fonts');
await wait(1500); await p.shot('2-plan'); desktop('3-desktop');
// A folder made to look like a plugged-in Garmin. The app should find it as a drive and put the sessions there.
const garmin = path.resolve('pretend-garmin'), inbox = path.join(garmin, 'GARMIN', 'NewFiles');
mkdirSync(inbox, { recursive: true }); writeFileSync(path.join(garmin, 'GARMIN', 'GarminDevice.xml'), '<Device><Model><Description>Edge test</Description></Model></Device>');
execFileSync('subst', ['R:', garmin]);
await p.js(`document.getElementById('week').querySelector('.pick[draggable]').click()`); await p.js(`document.getElementById('take-day').click()`);
await until('the pretend Garmin', () => p.js(`document.querySelector('#t-garmin')?.textContent.includes('Edge test')`), 30);
await p.js(`document.getElementById('t-g').open = true`); await p.shot('4-device'); await p.js(`document.querySelector('[data-t=copy]').click()`);
await until('the sessions on it', () => readdirSync(inbox).some(f => f.endsWith('.fit')), 30);
execFileSync('subst', ['R:', '/D']); await p.js(`document.querySelector('[data-t=close]').click()`);
say(`It put ${readdirSync(inbox).length} sessions on a pretend Garmin`);
await update(p, '5-next');

// 5. Remove it. The rider's data stays.
execFileSync(path.join(path.dirname(exe), `Uninstall ${NAME}.exe`), ['/S']);
await until('it to be removed', () => !existsSync(exe));
const after = openStore(file);
assert.equal(after.getDoc('marker'), 'kept'); assert.equal(after.getDoc('state').profile.ftp, 243); after.close();
say('Uninstalled, with the data kept');
feed.close(); feed.closeAllConnections();
