// Opens the rider's data and starts the server on this computer only.
import path from 'node:path';
import { createApp } from './app.js';
import { dataDir, openStore } from './store.js';

export const PORT = Number(process.env.PORT) || 4780; // sign-ins to Polar and WHOOP come back to this one

export async function start({ port = PORT, ...options } = {}) {
  const store = openStore(path.join(dataDir(), 'planner.db'));
  try {
    const server = await new Promise((ok, no) => { const s = createApp(store, options).listen(port, '127.0.0.1', err => err ? no(err) : ok(s)); });
    return { port: server.address().port, stop() { server.close(); server.closeAllConnections(); store.close(); } };
  } catch (e) { store.close(); throw e; }
}
