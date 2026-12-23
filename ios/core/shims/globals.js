// Things a browser or Node has and a bare JavaScript engine doesn't. Each does only what server/ needs.
import { Buffer as Base } from 'buffer';

const G = globalThis;
G.process = { env: {}, platform: 'ios', argv: [] };
G.console = Object.fromEntries(['log', 'warn', 'error', 'info', 'debug'].map(k => [k, (...a) => host.log(k, a.map(x => x instanceof Error ? `${x.name}: ${x.message}\n${x.stack ?? ''}` : typeof x === 'string' ? x : JSON.stringify(x)).join(' '))]));

// The buffer package doesn't know Node's name for the web-safe alphabet, though it can read it.
const from = Base.from;
Base.from = (v, enc, n) => from(v, enc === 'base64url' ? 'base64' : enc, n);
G.Buffer = Base;

G.TextEncoder ??= class { encode(s = '') { return new Uint8Array(Base.from(String(s), 'utf8')); } };
G.TextDecoder ??= class { decode(b = new Uint8Array()) { return (ArrayBuffer.isView(b) ? Base.from(b.buffer, b.byteOffset, b.byteLength) : Base.from(b)).toString('utf8'); } };
G.structuredClone ??= v => v === undefined ? v : JSON.parse(JSON.stringify(v)); // only plans go through it, and they are plain JSON

// ---- Timers
const timers = new Map(); let nextTimer = 1;
G.setTimeout = (f, ms = 0, ...a) => { const id = nextTimer++; timers.set(id, () => f(...a)); host.timer(id, Math.max(0, +ms || 0)); return { id, unref() { return this; }, ref() { return this; } }; };
G.clearTimeout = t => { if (t) timers.delete(t.id); };
G.__timer = id => { const f = timers.get(id); timers.delete(id); f?.(); };

// ---- Stopping
const fail = (name, text) => Object.assign(new Error(text), { name });
class Signal {
  aborted = false; reason = undefined; #on = new Set();
  addEventListener(type, f) { if (type === 'abort') this.#on.add(f); }
  removeEventListener(type, f) { this.#on.delete(f); }
  throwIfAborted() { if (this.aborted) throw this.reason; }
  fire(reason) { if (this.aborted) return; this.aborted = true; this.reason = reason; for (const f of this.#on) f({ type: 'abort', target: this }); this.#on.clear(); }
  static timeout(ms) { const s = new Signal(); setTimeout(() => s.fire(fail('TimeoutError', 'Took too long')), ms); return s; }
  static any(list) { const s = new Signal(); for (const x of list) { if (x.aborted) { s.fire(x.reason); break; } x.addEventListener('abort', () => s.fire(x.reason)); } return s; }
}
G.AbortSignal = Signal;
G.AbortController = class { signal = new Signal(); abort(reason) { this.signal.fire(reason ?? fail('AbortError', 'Stopped')); } };

// ---- Addresses
const plus = s => encodeURIComponent(s).replace(/%20/g, '+'), read = s => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
G.URLSearchParams ??= class {
  #all = [];
  constructor(v = '') { this.#all = typeof v === 'string' ? v.replace(/^\?/, '').split('&').filter(Boolean).map(p => { const i = p.indexOf('='); return i < 0 ? [read(p), ''] : [read(p.slice(0, i)), read(p.slice(i + 1))]; }) : Object.entries(v).map(([k, x]) => [k, String(x)]); }
  get(k) { return this.#all.find(p => p[0] === k)?.[1] ?? null; }
  [Symbol.iterator]() { return this.#all[Symbol.iterator](); }
  toString() { return this.#all.map(p => p.map(plus).join('=')).join('&'); }
};

// ---- Network
const waiting = new Map(); let nextFetch = 1;
class Headers { #h = {}; constructor(h = {}) { for (const [k, v] of Object.entries(h)) this.#h[k.toLowerCase()] = String(v); } get(k) { return this.#h[k.toLowerCase()] ?? null; } entries() { return Object.entries(this.#h)[Symbol.iterator](); } [Symbol.iterator]() { return this.entries(); } }
class Response {
  constructor({ status, headers, text, base64 }) { Object.assign(this, { status, ok: status >= 200 && status < 300, headers: new Headers(headers) }); this.raw = { text, base64 }; }
  async text() { return this.raw.text ?? Base.from(this.raw.base64 ?? '', 'base64').toString('utf8'); }
  async json() { return JSON.parse(await this.text()); }
  async arrayBuffer() { const b = this.raw.base64 != null ? Base.from(this.raw.base64, 'base64') : Base.from(this.raw.text ?? '', 'utf8'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
}
G.Headers ??= Headers;
G.fetch = (url, { method = 'GET', headers = {}, body, signal } = {}) => new Promise((ok, no) => {
  if (signal?.aborted) return no(signal.reason);
  const id = nextFetch++, h = { ...headers };
  if (body instanceof URLSearchParams && !Object.keys(h).some(k => k.toLowerCase() === 'content-type')) h['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
  const stop = () => { if (waiting.delete(id)) { host.stopFetch(id); no(signal.reason); } };
  signal?.addEventListener('abort', stop);
  waiting.set(id, r => { signal?.removeEventListener('abort', stop); r.error ? no(new TypeError(r.error)) : ok(new Response(r)); });
  host.fetch(id, JSON.stringify({ url: String(url), method, headers: h, body: body == null ? null : String(body) }));
});
G.__fetched = (id, json) => { const f = waiting.get(id); waiting.delete(id); f?.(JSON.parse(json)); };
