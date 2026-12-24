// Where a linked phone reaches this computer. It is open only while the rider is linking a phone or has one linked, and after stopping until the
// phone has heard of it, for 30 days at most. It is not the app's own server: that one still answers this computer alone. A caller sends one line, and gets one line back only if it holds the key.
import { createServer } from 'node:net';
import { hostname, networkInterfaces } from 'node:os';
import qr from 'qrcode-generator';
import { UserError } from './errors.js';

export const DOOR = Number(process.env.RIDE_PLANNER_DOOR) || 4781; // always the same, so a firewall rule goes on working
// Home and office networks hand out these addresses. Anyone calling from elsewhere is turned away, so the internet can't reach it.
export const near = a => { const ip = String(a ?? '').replace(/^::ffff:/i, ''); return /^(10|127|192\.168|169\.254|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(ip) || /^(::1$|fe[89ab][0-9a-f]:|f[cd][0-9a-f]{2}:)/i.test(ip); };
const MAX = 12e6, WAIT = 30e3, MOST = 8;

export function createDoor({ port = DOOR } = {}) {
  let server, opening; const calls = new Set();
  function answer(socket, hear) {
    if (calls.size >= MOST || !near(socket.remoteAddress)) return socket.destroy();
    calls.add(socket); socket.on('close', () => calls.delete(socket)).on('error', () => socket.destroy()); socket.setTimeout(WAIT, () => socket.destroy());
    const parts = []; let size = 0;
    socket.on('data', part => {
      const end = part.indexOf(10);
      parts.push(end < 0 ? part : part.subarray(0, end)); size += part.length;
      if (size > MAX) return socket.destroy();
      if (end < 0) return;
      socket.removeAllListeners('data');
      let out = null;
      try { out = hear(Buffer.concat(parts).toString('latin1')); } catch (e) { console.error('Sync failed:', e); }
      socket.end((out ?? '') + '\n');
    });
  }
  return {
    open: hear => opening ??= new Promise((ok, no) => {
      server = createServer({ allowHalfOpen: true }, s => answer(s, hear));
      server.once('error', e => { opening = server = null; no(e.code === 'EADDRINUSE' ? new UserError('Another program is using the place LegRoom syncs from. Restart your computer and try again.') : e); });
      server.listen(port, () => ok(server.address().port)); server.unref();
    }),
    close() { server?.close(); for (const s of calls) setTimeout(() => s.destroy(), 1000).unref(); opening = server = null; },
    // The code as a drawing, dark on white with the quiet edge that cameras need.
    picture(text) {
      const q = qr(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
      return { size: n + 8, path: d };
    },
    // The computer's name goes on working when the router hands out new addresses. The addresses are for networks where names don't.
    hosts() {
      const all = Object.entries(networkInterfaces()).flatMap(([n, l]) => l.map(a => ({ ...a, virtual: /virtual|vethernet|docker|wsl|vpn|loopback|^(veth|br-|utun)/i.test(n) }))).filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.') && near(a.address));
      const name = hostname().split('.')[0];
      return [...(/^[\w-]+$/.test(name) ? [name + '.local'] : []), ...all.sort((a, b) => a.virtual - b.virtual).map(a => a.address)].slice(0, 6);
    },
  };
}
