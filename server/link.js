// One plan on two devices. The phone talks straight to the computer over the rider's own Wi-Fi, and nothing goes through a server on
// the internet. The computer shows a code, the phone scans it, and from then on everything between them is locked with a key only they have.
//   Goes across: the plan, goals, settings and check-ins, rides, sleep and HRV, commitments from each device's calendars, and which
//                changes to them the rider has seen.
//   Stays put:   keys, the chat, what may go to an AI, and where an event takes place.
// Data from a connected service keeps its source, so the AI rules in sources.js hold on both devices.
import * as events from './events.js';
import { UserError } from './errors.js';
import { noStamps, pieces } from './merge.js';
import * as shift from './shift.js';
import { newKey, open, seal } from './seal.js';
import { SOURCES, source } from './sources.js';
import { addDays } from '../shared/engine.js';

const LENT = 60 * 864e5, OWED = 30 * 864e5; // how long borrowed data lasts without a sync, and how long a goodbye waits for the other device
const VERSION = 1, PAIRING = 10 * 6e4, UP = 'legroom 1 up', down = n => `legroom 1 down ${n}`, SECTIONS = ['plan', 'rides', 'nights', 'events', 'seen'];
const print = v => { const s = JSON.stringify(v); let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15; } return `${s.length}.${a >>> 0}.${b >>> 0}`; };

// The code on the computer's screen, as text: where to find it and a key for this one meeting.
export const writeCode = ({ key, port, hosts }) => `legroom:1:${key}:${port}:${hosts.join(',')}`;
export function readCode(text) {
  const m = /^legroom:(\d+):([\w-]{43}):(\d{1,5}):([\w.,:-]+)$/.exec(String(text ?? '').trim());
  if (!m) throw new UserError('That isn’t a LegRoom code. On your computer, open Settings, then Sync with your iPhone.');
  if (+m[1] !== VERSION) throw new UserError('These two versions of LegRoom don’t match. Update both, then try again.');
  return { key: m[2], port: +m[3], hosts: m[4].split(',').slice(0, 8) };
}

export function createLink(store, { today, name, door = null, talk = null, changed = () => {}, drop }) {
  const get = () => store.getDoc('link', null), set = more => store.setDoc('link', { ...get(), ...more });
  const key = () => store.secrets().link;
  const mine = () => { const s = store.secrets(); return SOURCES.map(x => x.id).filter(id => s[id]); }; // connected on this device
  let meeting = null, rev = 0, busy = null;

  // Stopping while the other device is away leaves a goodbye for it, so that it lets go of what it borrowed when they next meet.
  const goodbye = () => store.getDoc('link:bye', null);
  function owe(link, k) { store.setDoc('link:bye', { role: link.role, port: link.port, hosts: link.hosts, n: link.n, since: Date.now() }); store.setSecret('bye', k); }
  function settle() { store.setDoc('link:bye', null); store.setSecret('bye', ''); }

  // ---- What this device has to say
  function sections() {
    const on = mine(), from = addDays(today(), -400);
    return {
      plan: { parts: pieces(store.state()), ...store.stamps() },
      rides: { list: store.rides(from).filter(r => !source(r.source) || on.includes(r.source) && !String(r.ext).startsWith('usb:')).map(({ id, ...r }) => r).reverse(), marks: store.rideMarks() },
      nights: store.nights().filter(n => on.includes(n.source) && n.date >= addDays(today(), -130)),
      events: events.toShare(store, today()),
      seen: shift.only(shift.seen(store), [...on, ...get()?.borrowed ?? []]),
    };
  }
  // A section goes across only when the other side doesn't have it as it is now. `have` says what this side has.
  function pack(known, more) {
    if (more.bye) return { v: VERSION, ...more };
    const all = sections(), out = { v: VERSION, name, services: mine(), have: get()?.have ?? {}, prints: {}, ...more };
    for (const s of SECTIONS) { out.prints[s] = print(all[s]); if (known?.[s] !== out.prints[s]) out[s] = all[s]; }
    return out;
  }
  // ---- Taking in what the other device said
  function take(msg) {
    const link = get(), on = mine(), had = JSON.stringify([link.borrowed, link.name]); let hit = false;
    const borrowed = new Set(link.borrowed ?? []), refused = link.refused ?? [], theirs = SOURCES.map(s => s.id).filter(id => msg.services?.includes(id) && !on.includes(id) && !refused.includes(id));
    for (const id of [...borrowed]) if (!theirs.includes(id)) { borrowed.delete(id); if (!on.includes(id)) { drop(id); hit = true; } } // disconnected there, so gone here too
    if (msg.plan) hit = store.join(msg.plan) || hit;
    if (msg.rides) {
      const marks = Object.entries(msg.rides.marks ?? {}).filter(([, m]) => m.gone === false).map(([d]) => d);
      for (const r of msg.rides.list) {
        if (source(r.source) && !theirs.includes(r.source)) continue;
        if (marks.includes(r.start)) store.unremove(r);
        if (store.addRide(r, { quiet: true, lent: !!source(r.source) }).added) hit = true;
      }
      for (const id of theirs) { const there = new Set(msg.rides.list.filter(r => r.source === id).map(r => r.ext)); for (const r of store.rides(addDays(today(), -400))) if (r.source === id && !there.has(r.ext) && !String(r.ext).startsWith('usb:')) { store.dropRide({ ...r, ext: null }); hit = true; } }
      hit = store.joinRideMarks(msg.rides.marks ?? {}) || hit;
    }
    if (msg.nights) for (const id of theirs) { store.dropNights(id, '9999'); for (const n of msg.nights) if (n.source === id) store.setNight(id, n.date, n); hit = true; }
    if (msg.events) { events.keep(store, msg.events, msg.kind === 'phone' ? 'iPhone' : 'computer', today()); hit = true; }
    // A week it remembers may have been shaped by a service that has been disconnected since, or isn't wanted here.
    if (msg.seen) hit = shift.join(store, shift.only(msg.seen, [...on, ...theirs])) || hit;
    for (const id of theirs) borrowed.add(id);
    const have = { ...link.have }; for (const s of SECTIONS) if (msg[s]) have[s] = msg.prints[s];
    set({ borrowed: [...borrowed], name: String(msg.name ?? '').slice(0, 60), have, known: msg.have ?? {}, at: Date.now(), error: null });
    if (hit || had !== JSON.stringify([get().borrowed, get().name])) { rev++; changed(); }
  }
  function begin(more) { shift.forget(store); store.setDoc('ridemarks', {}); store.setDoc('link', { borrowed: [], refused: [], have: {}, known: {}, n: 0, since: Date.now(), ...more }); }
  function end() {
    const link = get(); if (!link) return;
    store.setDoc('link', null); store.setSecret('link', ''); store.setDoc('stamps', noStamps()); store.setDoc('ridemarks', {});
    events.forget(store); shift.forget(store);
    for (const id of link.borrowed ?? []) if (!mine().includes(id)) drop(id);
    rev++; changed();
  }

  // ---- The computer's side: it waits for the phone
  function hear(text) {
    const bye = goodbye(), last = bye?.role === 'computer' ? open(store.secrets().bye, text, UP) : null;
    if (last != null) {
      const { n } = JSON.parse(last), k = store.secrets().bye; if (!(n > bye.n)) return null;
      settle(); if (!get() && !meeting) door?.close();
      return seal(k, JSON.stringify({ bye: true }), down(n));
    }
    const link = get(); let k = key(), said = link && k ? open(k, text, UP) : null;
    if (said == null && meeting && Date.now() < meeting.until && (said = open(meeting.key, text, UP)) != null) k = meeting.key;
    if (said == null) return null; // not one of ours, so it is told nothing
    const msg = JSON.parse(said), reply = o => seal(k, JSON.stringify(o), down(msg.n));
    if (msg.v !== VERSION) return reply({ error: 'These two versions of LegRoom don’t match. Update both, then try again.' });
    if (k === meeting?.key) {
      if (!msg.join) return null;
      if (msg.keep !== 'phone' && !store.state().setup) return reply({ error: 'There is no plan on the computer yet. Finish setting it up there, or keep the plan from this iPhone.' });
      if (link) owe(link, key()); // the phone it was linked to before
      end(); begin({ role: 'computer' });
      const fresh = newKey(); store.setSecret('link', fresh);
      if (msg.keep === 'phone') store.adopt(msg.plan); else store.stampAll();
      take({ ...msg, plan: null });
      meeting.met = true;
      return reply(pack(null, { kind: 'computer', key: fresh, hosts: door?.hosts() }));
    }
    if (!(msg.n > link.n)) return null; // heard before
    set({ n: msg.n }); if (meeting?.met) meeting = null; // the phone has its own key now, so the code is spent
    if (msg.bye) { end(); door?.close(); return reply({ bye: true }); }
    take(msg);
    return reply(pack(msg.have, { kind: 'computer', hosts: door?.hosts() }));
  }
  async function wait() {
    if (!door) throw new UserError('Start this from LegRoom on your computer.');
    const port = await door.open(hear);
    meeting = { key: newKey(), until: Date.now() + PAIRING, port };
    const { until } = meeting, t = setTimeout(() => { if (!get() && !goodbye() && !(meeting?.until > until)) door.close(); }, PAIRING + 1000); t.unref?.();
    return view();
  }

  // ---- The phone's side: it calls
  const next = () => Math.max(Date.now(), (get()?.n ?? 0) + 1);
  async function call(k, where, more, known) {
    const n = next(); if (get()) set({ n });
    const heard = await talk({ ...where, text: seal(k, JSON.stringify(pack(known, { ...more, kind: 'phone', n })), UP), wait: more.join ? 25e3 : more.bye ? 3e3 : 8e3 });
    const text = heard ? open(k, heard, down(n)) : null;
    if (text == null) throw new UserError(heard === '' ? 'Your computer didn’t recognise this iPhone. Show a new code there and scan it.' : 'Your computer couldn’t be reached. LegRoom has to be open there, on the same Wi-Fi.', 502);
    const msg = JSON.parse(text); if (msg.error) throw new UserError(msg.error);
    return msg;
  }
  async function meet(code, keep) {
    const { key: k, port, hosts } = readCode(code);
    if (keep === 'phone' && !store.state().setup) throw new UserError('There is no plan on this iPhone yet. Keep the one from the computer.');
    if (get()) await leave();
    store.stampAll();
    const msg = await call(k, { port, hosts }, { join: true, keep }, null);
    begin({ role: 'phone', port, hosts: msg.hosts?.length ? msg.hosts : hosts, n: Date.now() });
    store.setSecret('link', msg.key);
    if (keep !== 'phone') store.adopt(msg.plan);
    take({ ...msg, plan: keep === 'phone' ? msg.plan : null });
    await sync(); // tells the computer the new key arrived
  }
  function sync() {
    if (get()?.role !== 'phone') return Promise.resolve();
    return busy ??= (async () => {
      try {
        const link = get(), msg = await call(key(), link, {}, link.known);
        if (!get()) return;
        if (msg.bye) return end(); // stopped on the computer
        if (msg.hosts?.length) set({ hosts: msg.hosts });
        take(msg);
      } catch (e) { if (get()) set({ error: e instanceof UserError ? e.message : 'The sync failed.', tried: Date.now() }); throw e; }
    })().finally(() => { busy = null; });
  }
  const sayBye = (k, link) => call(k, link, { bye: true }).then(() => true, () => false);
  async function leave({ wiping = false } = {}) {
    const link = get(), k = key(); meeting = null;
    if (link && !(link.role === 'phone' && await sayBye(k, link)) && !wiping) owe(link, k);
    end(); if (wiping || !goodbye()) door?.close();
  }
  // Now and then: says a goodbye that is still owed, and lets go of borrowed data when the devices haven't met for a long time.
  let tidied = 0;
  function tidy(now = Date.now()) {
    if (now - tidied < 6e4) return;
    tidied = now;
    const bye = goodbye(), link = get();
    if (bye && now - bye.since > OWED) { settle(); if (!link && !meeting) door?.close(); }
    else if (bye?.role === 'phone') { const k = store.secrets().bye; return sayBye(k, bye).then(ok => { if (ok && store.secrets().bye === k) settle(); }); }
    if (link?.borrowed.length && now - (link.at ?? link.since) > LENT) { for (const id of link.borrowed) if (!mine().includes(id)) drop(id); set({ borrowed: [], have: {} }); rev++; changed(); }
  }

  function view() {
    const link = get(), waiting = meeting && Date.now() < meeting.until && !meeting.met;
    return {
      rev, here: !!door, on: !!link, name: link?.name || null, at: link?.at ?? null, error: link?.error ?? null, borrowed: link?.borrowed ?? [],
      ...(waiting ? { code: writeCode({ ...meeting, hosts: door.hosts() }), until: meeting.until } : {}),
    };
  }
  return {
    view, wait, meet, sync, leave, hear, tidy,
    borrowed: id => !!get()?.borrowed?.includes(id),
    // Connecting or disconnecting a service here changes what may come across.
    connected(id) { const l = get(); if (l) set({ borrowed: l.borrowed.filter(x => x !== id), refused: l.refused.filter(x => x !== id), have: {} }); },
    disconnected(id) { const l = get(); if (l) set({ borrowed: l.borrowed.filter(x => x !== id), refused: [...new Set([...l.refused, id])], have: {} }); },
    cancel() { meeting = null; if (!get() && !goodbye()) door?.close(); },
    start: () => (get() ?? goodbye())?.role === 'computer' ? door?.open(hear) : undefined,
  };
}
