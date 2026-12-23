// The app's server, in a process of its own so that a long import never freezes the window.
import { start } from '../server/start.js';

const tell = m => process.parentPort.postMessage(m);
let app;
process.parentPort.on('message', async ({ data }) => {
  if (data.stop) { app?.stop(); process.exit(0); }
  try { app = await start({ port: data.port, desktop: true }); tell({ port: app.port }); } catch (e) { tell({ error: e.code ?? e.message }); }
});
