// Opens the rider's data and starts the server on this computer only.
import path from 'node:path';
import { hostname } from 'node:os';
import { createApp } from './app.js';
import { createDoor } from './door.js';
import { dataDir, openStore } from './store.js';

export const PORT = Number(process.env.PORT) || 4780; // sign-ins to Polar and WHOOP come back to this one

export async function start({ port = PORT, ...options } = {}) {
  const store = openStore(path.join(dataDir(), 'planner.db')), door = createDoor(options.doorPort == null ? {} : { port: options.doorPort });
  try {
    const server = await new Promise((ok, no) => { const app = createApp(store, { device: hostname(), ...options, door }), s = app.listen(port, '127.0.0.1', err => { if (err) return no(err); app.link.start()?.catch(e => console.error('Sync can’t start:', e)); ok(Object.assign(s, { app })); }); });
    const timer = setInterval(() => server.app.catchUp(), 5 * 6e4); // rides, calendars and services keep coming in while the app is open
    return { port: server.address().port, stop() { clearInterval(timer); door.close(); server.close(); server.closeAllConnections(); store.close(); } };
  } catch (e) { store.close(); throw e; }
}
