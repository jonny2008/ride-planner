// Stands in for Express: the same routes, called directly instead of over the network.
const skip = (req, res, next) => next();
const express = () => {
  const layers = [], add = (method, path, fn) => { layers.push({ method, fn, match: matcher(path, !method) }); };
  const app = {
    disable() {},
    use(a, b) { typeof a === 'string' ? add(null, a, b) : add(null, null, a); },
    request(method, url, body, binary) {
      let finish; const done = new Promise(ok => { finish = ok; });
      const [path, query = ''] = url.split('?'), closers = [], headers = { host: 'localhost', 'x-ride-planner': '1' };
      const req = { method, path, url, headers, params: {}, query: Object.fromEntries(new URLSearchParams(query)), body: undefined, socket: { localPort: 0 }, get: k => headers[k.toLowerCase()] };
      const res = {
        statusCode: 200, headersSent: false, writableEnded: false, destroyed: false, type: 'application/json',
        status(n) { this.statusCode = n; return this; },
        set(k, v) { for (const [a, b] of Object.entries(typeof k === 'string' ? { [k]: v } : k)) if (a.toLowerCase() === 'content-type') this.type = b; return this; },
        json(v) { this.type = 'application/json'; return this.send(JSON.stringify(v)); },
        send(text = '') { if (!this.writableEnded) { this.headersSent = this.writableEnded = true; finish({ status: this.statusCode, body: String(text), type: this.type }); } return this; },
        end(text) { return this.send(text); },
        redirect(status, to) { return this.status(status).send(to); },
        on(type, f) { if (type === 'close') closers.push(f); return this; },
      };
      // server/app.js ends with its "not found" and error handlers, so a route added later goes ahead of them.
      const routes = layers.filter(l => l.method), order = [...layers.filter(l => !l.method && l.fn.length < 4 && layers.indexOf(l) < layers.indexOf(routes[0])), ...routes, ...layers.filter(l => !l.method && layers.indexOf(l) > layers.indexOf(routes[0]))];
      const step = async (i, err) => {
        for (; i < order.length; i++) {
          const l = order[i], params = (!l.method || l.method === method) && (l.fn.length === 4) === !!err && l.match(path);
          if (!params) continue;
          req.params = params; let used = false;
          const next = e => { used = true; return step(i + 1, e ?? undefined); };
          try { return await (err ? l.fn(err, req, res, next) : l.fn(req, res, next)); } catch (e) { if (used) throw e; return step(i + 1, e); }
        }
        if (!res.writableEnded) res.status(err ? 500 : 404).json({ error: err ? 'Something went wrong. Try again.' : 'Not found' });
      };
      try { req.body = body == null ? undefined : binary ? Buffer.from(body, 'base64') : JSON.parse(body); } catch { req.body = undefined; }
      step(0).catch(e => { console.error(e); if (!res.writableEnded) res.status(500).json({ error: 'Something went wrong. Try again.' }); });
      return { done, close() { if (res.writableEnded) return; res.destroyed = true; closers.forEach(f => f()); finish({ status: 499, body: '{"error":"Stopped."}', type: 'application/json' }); } };
    },
  };
  for (const m of ['get', 'post', 'delete']) app[m] = (path, ...fns) => add(m.toUpperCase(), path, fns.at(-1));
  return app;
};
function matcher(path, prefix) {
  if (path == null) return () => ({});
  const names = [], re = new RegExp('^' + path.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; }) + (prefix ? '(?:/|$)' : '$'));
  return p => { const m = re.exec(p); return m && Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])])); };
}
express.static = express.json = express.raw = () => skip;
export default express;
