import { spawn } from 'node:child_process';
import path from 'node:path';
import { createApp } from './app.js';
import { dataDir, openStore } from './store.js';

const port = Number(process.env.PORT) || 4780, url = `http://127.0.0.1:${port}`;
const open = () => {
  if (!process.argv.includes('--open')) return;
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};
const store = openStore(path.join(dataDir(), 'planner.db'));
const server = createApp(store).listen(port, '127.0.0.1', err => {
  if (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    console.log(`Ride Planner is already running at ${url}`);
    open();
    return store.close();
  }
  console.log(`\n  Ride Planner is running at ${url}\n  Your data is in ${dataDir()}\n  Keep this window open while you use it. Close it to stop.\n`);
  open();
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { server.close(); server.closeAllConnections(); store.close(); process.exit(0); });
