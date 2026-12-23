// Runs the app without its own window, for development: the page opens in a browser instead.
import { spawn } from 'node:child_process';
import { NAME } from './name.js';
import { PORT, start } from './start.js';
import { dataDir } from './store.js';

const url = `http://127.0.0.1:${PORT}`;
const open = () => {
  if (!process.argv.includes('--open')) return;
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};
try {
  const app = await start();
  console.log(`\n  ${NAME} is running at ${url}\n  Your data is in ${dataDir()}\n`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { app.stop(); process.exit(0); });
} catch (e) {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`${NAME} is already running at ${url}`);
}
open();
