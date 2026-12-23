// The web server. It listens only on this computer.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import * as E from '../shared/engine.js';
import { CHECKED, LEVELS, TOPICS } from '../shared/science.js';
import * as calendar from './calendar.js';
import { AI_OPS, applyChanges } from './change.js';
import * as coach from './coach.js';
import { UserError } from './errors.js';
import * as folders from './folders.js';
import * as intervals from './intervals.js';
import * as oauth from './oauth.js';
import { estimateFtp, fitness, loadSummary, readRideFile, review, withLoad } from './rides.js';
import * as device from './device.js';
import { icsFor, zwoFor } from './files.js';
import { NAME } from './name.js';
import { fileName, fitFor } from './fit.js';
import { PROVIDERS, provider } from './providers.js';
import * as sessions from './sessions.js';
import { SOURCES, allowed, markOrigins, mergeOrigins, source, stateFor } from './sources.js';
import { view } from './week.js';
import { forecast, places } from './weather.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export function createApp(store, { clock = () => new Date(), ask = coach.ask, weather = forecast, background = true, desktop = false } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // Only pages served by this app may use it: a wrong Host means DNS rebinding, a missing header means another site.
  app.use((req, res, next) => {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return res.status(403).end('Open this app at http://localhost');
    if (req.path.startsWith('/api/') && req.method !== 'GET' && req.get('x-ride-planner') !== '1') return res.status(403).json({ error: 'Not allowed' });
    res.set({ 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin' });
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  for (const f of ['newsreader', 'figtree']) app.use('/fonts/' + f, express.static(path.join(root, 'node_modules/@fontsource-variable', f)));
  for (const [url, file] of [['/', 'index.html'], ['/index.html', 'index.html'], ['/signed-in.html', 'signed-in.html'], ['/manifest.webmanifest', 'manifest.webmanifest']])
    app.get(url, (req, res) => { res.set('Content-Type', file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/manifest+json').send(readFileSync(path.join(root, 'public', file), 'utf8').replaceAll('%NAME%', NAME)); });
  app.use(express.static(path.join(root, 'public')));
  app.use(express.json({ limit: '16mb' }));

  const today = () => E.iso(clock());
  const monday = v => E.parseDate(v) ? E.mondayOf(v) : E.mondayOf(today());
  const see = async (state, week, more) => view(store, state, week, { now: clock(), forecast: await weather(state.profile), ...more });
  const provided = () => provider(store.getDoc('ai', {}).provider) ?? provider(coach.ready(provider('claude-opus'), store.secrets().anthropic) ? 'claude-opus' : 'groq');
  const aiReady = () => { const p = provided(); return coach.ready(p, store.secrets()[p.secret]); };
  // Data from a connected service only goes to an AI after the rider switches it on, for that service and that AI company,
  // and stops the moment it is switched off. Some AI companies never get it, and some services never share it (sources.js).
  const consent = () => ({ on: [], ever: [], from: 0, ...store.getDoc('sharing', {}) });
  const shared = () => { const c = consent(), p = provided(); return p.garmin && c.who === p.who ? c.on.filter(id => source(id)?.ai === 'ask') : []; };
  const here = () => { const keys = store.secrets(); return SOURCES.filter(s => keys[s.id] || store.hasData(s.id)); };
  const withheld = () => { const on = shared(); return here().filter(s => !on.includes(s.id)); };
  // Earlier answers may repeat what was shared, so whenever something stops being shared the AI starts from a clean history.
  const setConsent = on => { const c = consent(), less = c.on.some(id => !on.includes(id)); store.setDoc('sharing', { who: provided().who, on, ever: [...new Set([...c.ever, ...on])], at: clock().toISOString(), from: less ? store.messages().at(-1)?.id ?? c.from : c.from }); };
  // Agreeing to share with one company doesn't cover the next.
  const endOldConsent = () => { if (consent().on.length !== shared().length) setConsent([]); };
  // Every service whose data may have shaped the plan as it stands, including through what was kept from it earlier.
  const planOrigins = s => mergeOrigins(here().map(x => ({ source: x.id })), store.rides(E.addDays(today(), -60)).filter(r => source(r.source)).map(r => ({ source: r.source, ...(r.via ? { via: r.via } : {}) })), s.profile.ftpFrom, ...[...s.goals, ...s.events, ...Object.values(s.locks)].map(x => x.from), ...Object.values(s.checks[today()]?.from ?? {}));
  // Before version 0.4 none of this was marked, so on the first start anything that could be a service's counts as one.
  if (!store.getDoc('origins', 0)) {
    const s = store.state(), all = planOrigins(s), hit = store.rides().find(r => source(r.source) && r.best20 && Math.round(r.best20 * .95) === s.profile.ftp);
    if (hit) s.profile.ftpFrom = [{ source: hit.source, ...(hit.via ? { via: hit.via } : {}) }];
    const saw = consent().ever.map(id => ({ source: id })), day = s.checks[today()]; // an AI that saw a service's data may have suggested any of these
    if (saw.length) { if (s.profile.ftp) s.profile.ftpFrom ??= saw; for (const x of [...s.goals, ...s.events]) x.from ??= saw; if (day) day.from ??= Object.fromEntries(Object.keys(day).map(k => [k, saw])); }
    if (all.length) { store.setDoc('planned', Object.fromEntries(Object.entries(store.getDoc('planned', {})).map(([d, p]) => [d, { ...p, from: all }]))); for (const l of Object.values(s.locks)) l.from ??= all; store.save(s, { undoable: false }); store.clearUndo(); }
    store.setDoc('origins', 1);
  }
  // Remember what today's plan was, so the ride can be compared with it afterwards.
  function remember(v) {
    const d = v.days.find(d => d.today);
    if (!d || d.past || !v.setup) return;
    const all = store.getDoc('planned', {}), was = all[d.date];
    if (was?.kind === d.kind && was?.min === d.min) return;
    const s = store.state(), from = s.locks[d.date] ? s.locks[d.date].from : planOrigins(s);
    // `first` is the plan as the day began, before a check-in or a change moved it.
    const now = { kind: d.kind, min: d.min, start: d.start ?? null, ...(from?.length ? { from } : {}) };
    all[d.date] = { ...now, first: was ? was.first ?? { kind: was.kind, min: was.min, start: was.start ?? null, ...(was.from ? { from: was.from } : {}) } : now };
    store.setDoc('planned', Object.fromEntries(Object.entries(all).sort().slice(-90)));
  }
  const linked = from => { const dates = Array.from({ length: 28 }, (_, i) => E.addDays(from, i)); return Object.entries(calendar.eventsFor(store, dates)).flatMap(([date, l]) => l.map(e => ({ ...e, date }))); };
  const ctx = week => { const a = E.mondayOf(today()); return { today: today(), calendar: [...linked(a), ...(week && (week < a || week > E.addDays(a, 21)) ? linked(week) : [])] }; };

  async function messages(state) {
    const list = store.messages(), out = [];
    for (const m of list) {
      if (m.state !== 'open') { out.push({ id: m.id, who: m.who, text: m.text, state: m.state, notes: m.notes }); continue; }
      const a = E.mondayOf(today()), r = applyChanges(state, m.changes, ctx(), AI_OPS), moves = [];
      for (const w of [a, E.addDays(a, 7)]) moves.push(...E.diff((await see(state, w)).plan, (await see(r.state, w)).plan).map(d => ({ ...d, next: w !== a })));
      out.push({ id: m.id, who: m.who, text: m.text, state: 'open', notes: r.notes, moves });
    }
    return out;
  }
  async function answer(res, week, before) {
    const state = store.state(), v = await see(state, week);
    remember(v.json);
    for (const d of v.json.days) d.answer = sessions.answered(store, d.date, today());
    res.json({ ...v.json, question: state.setup ? sessions.question(store, today(), clock().getHours() * 60 + clock().getMinutes()) : null, withheld: withheld().map(s => s.name), canUndo: store.canUndo(), changed: before ? E.diff(before, v.plan) : undefined, messages: await messages(state), ai: aiReady(), aiName: provided().who });
  }
  async function change(week, res, make) {
    const old = store.state(), before = (await see(old, week)).plan, next = make(old, before);
    // Setup steps aren't something to undo back into.
    store.save(next, { undoable: old.setup });
    await answer(res, week, before);
    sendSoon();
  }

  const running = {};
  function sync(id) { // one at a time for each service
    const s = source(id), doc = () => store.getDoc('sync:' + id, {});
    if (!store.secrets()[id]) throw new UserError(`Connect ${s.name} in Settings first.`);
    return running[id] ??= (async () => {
      const last = doc();
      try {
        const got = { rides: [], nights: [], hrv: [], left: 0, ...await s.api.sync({ store, today: today(), first: !last.ok || !!last.first }) };
        for (const n of [...got.nights, ...got.hrv]) store.setNight(id, n.date, n);
        if (s.api.KEEP) { const old = E.addDays(today(), -s.api.KEEP); store.dropNights(id, old); sessions.dropPlans(store, id, old); }
        const added = got.rides.filter(r => store.addRide(r, { quiet: true }).added).length;
        store.setDoc('sync:' + id, { ok: Date.now(), tried: Date.now(), nights: got.nights.length, hrv: got.hrv.length, rides: added, left: got.left });
      } catch (e) {
        if (!(e instanceof UserError)) console.error(`${s.name} sync failed:`, e);
        store.setDoc('sync:' + id, { ...last, tried: Date.now(), error: e instanceof UserError ? e.message : 'The sync failed.' });
        throw e;
      }
    })().finally(() => { delete running[id]; });
  }
  let catching = false;
  function catchUp() { // quiet refresh when the app is opened
    if (!background || catching) return;
    catching = true;
    const due = SOURCES.filter(s => store.secrets()[s.id] && Date.now() - (store.getDoc('sync:' + s.id, {}).tried ?? 0) > 36e5);
    Promise.allSettled([calendar.refresh(store), folders.scan(store), ...due.map(s => sync(s.id))]).then(() => sendSoon()).finally(() => { catching = false; });
  }
  // Sending sessions to the rider's intervals.icu calendar: this week and next, and only when something there would change.
  let timer, sending = Promise.resolve();
  const send = ({ force = false } = {}) => sending = sending.catch(() => {}).then(async () => {
    const key = store.secrets().intervals, state = store.state(), a = E.mondayOf(today()), was = store.getDoc('sent', {});
    try {
      const days = (await Promise.all([a, E.addDays(a, 7)].map(w => see(state, w)))).flatMap(v => v.json.days), print = JSON.stringify([today(), intervals.events(days)]);
      if (force || was.print !== print) store.setDoc('sent', { auto: store.getDoc('sent', {}).auto, print, count: await intervals.send(key, days), at: Date.now() });
    } catch (e) { store.setDoc('sent', { ...store.getDoc('sent', {}), error: e instanceof UserError ? e.message : 'Sending failed.' }); throw e; }
  });
  function sendSoon() { // waits for a pause, so a run of changes is sent once
    if (!background || !store.secrets().intervals || !store.getDoc('sent', {}).auto) return;
    clearTimeout(timer);
    timer = setTimeout(() => send().catch(() => {}), 4000); timer.unref();
  }

  app.get('/api/view', async (req, res) => { await answer(res, monday(req.query.week)); catchUp(); });
  app.post('/api/change', (req, res) => {
    const week = monday(req.body?.week);
    return change(week, res, (s, plan) => markOrigins(s, applyChanges(s, req.body?.changes, ctx(week)).state, { origins: planOrigins(s), planned: date => plan.days.find(d => d.date === date)?.kind }));
  });
  app.post('/api/swap', async (req, res) => {
    const { a, b } = req.body ?? {}, week = monday(req.body?.week), P = (await see(store.state(), week)).plan;
    const [A, B] = [a, b].map(d => P.days.find(x => x.date === d));
    if (!A || !B || A === B || [A, B].some(x => x.past || E.KINDS[x.kind].fixed)) throw new UserError('Those two days can’t be swapped.');
    const put = (date, x) => ({ op: 'set_session', date, kind: x.kind, minutes: x.min });
    await change(week, res, s => {
      const next = applyChanges(s, [put(b, A), put(a, B)], ctx(week)).state, origins = planOrigins(s);
      for (const [to, was] of [[b, a], [a, b]]) { const from = s.locks[was] ? s.locks[was].from : origins; if (next.locks[to]) { if (from?.length) next.locks[to].from = from; else delete next.locks[to].from; } }
      return next;
    });
  });
  app.post('/api/undo', async (req, res) => {
    const week = monday(req.body?.week), before = (await see(store.state(), week)).plan;
    store.undo();
    await answer(res, week, before);
  });

  // How a planned session went. Kept here only: the chat below never includes it.
  app.post('/api/sessions/:date', async (req, res) => {
    if (!E.parseDate(req.params.date)) throw new UserError('That day isn’t valid.');
    sessions.answer(store, req.params.date, req.body ?? {}, { today: today(), at: clock().toISOString() });
    await answer(res, monday(req.body?.week));
  });

  const planned = () => store.getDoc('planned', {});
  app.get('/api/science', (req, res) => res.json({ checked: CHECKED, levels: LEVELS, topics: TOPICS }));

  const rideList = () => { const p = store.state().profile, list = store.rides(E.addDays(today(), -400)).map(r => withLoad(r, p)), plans = planned(), may = allowed(shared()); return { rides: list.map((r, i) => i < 10 && r.bike ? { ...r, review: review(r, plans[r.date], E.KINDS, E.dur), hidden: !may(r.source, r.via) } : r), load: loadSummary(list, today()), today: today(), profile: { ftp: p.ftp, maxHr: p.maxHr } }; };
  app.get('/api/rides', (req, res) => res.json(rideList()));
  app.post('/api/rides', (req, res) => {
    const b = req.body ?? {}, min = Math.round(+b.min), km = +b.km || null, hr = +b.hr || null, np = +b.np || null;
    if (!E.parseDate(b.date) || b.date > today() || E.toMin(b.time) == null) throw new UserError('Pick a date and time that isn’t in the future.');
    if (!(min >= 1 && min <= 1440)) throw new UserError('Enter how many minutes you rode.');
    if (km && !(km > 0 && km < 1000) || hr && !(hr > 30 && hr < 240) || np && !(np > 0 && np < 1000)) throw new UserError('One of those numbers looks wrong.');
    store.addRide({ source: 'typed', start: `${b.date}T${E.hm(E.toMin(b.time))}`, name: String(b.name || 'Ride').slice(0, 120), sport: 'cycling', bike: true, min, km, hr, np, effort: ['easy', 'steady', 'hard'].includes(b.effort) ? b.effort : null });
    res.json(rideList());
  });
  app.post('/api/rides/file', express.raw({ type: 'application/octet-stream', limit: '45mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new UserError('Choose a .fit, .tcx or .gpx file.');
    const { added } = store.addRide(await readRideFile(req.body));
    res.json({ ...rideList(), added });
  });
  app.post('/api/rides/:id', (req, res) => {
    if (!['easy', 'steady', 'hard'].includes(req.body?.effort) || !store.rateRide(+req.params.id, req.body.effort)) throw new UserError('That ride couldn’t be updated.');
    res.json(rideList());
  });
  app.post('/api/estimate', async (req, res) => { // the server works it out again, so it knows whose ride it came from
    const e = estimateFtp(store.rides(E.addDays(today(), -400)).map(r => withLoad(r, store.state().profile)), today());
    if (!e) throw new UserError('There is no estimate yet.');
    await change(monday(req.body?.week), res, s => { const next = applyChanges(s, [{ op: 'profile', ftp: e.watts, power: true }], ctx()).state; if (source(e.from.source)) next.profile.ftpFrom = [e.from]; return next; });
  });
  app.get('/api/trends', (req, res) => {
    const p = store.state().profile, list = store.rides(E.addDays(today(), -400)).map(r => withLoad(r, p));
    const { days: nights, hrvFrom } = store.nightsSince(E.addDays(today(), -59)), checks = store.state().checks;
    const days = Array.from({ length: 60 }, (_, i) => E.addDays(today(), i - 59)).map(date => ({ date, sleep: checks[date]?.sleep ?? nights[date]?.sleep ?? null, hrv: nights[date]?.ms ?? null }));
    const named = e => e && { ...e, by: source(e.from.source)?.name ?? null };
    res.json({ ...fitness(list, today()), days, hrvFrom: source(hrvFrom)?.name ?? null, sleepFrom: [...new Set(days.filter(d => d.sleep != null && checks[d.date]?.sleep == null).map(d => source(nights[d.date].sleepFrom)?.name))].filter(Boolean), ftp: { now: p.ftp, estimate: named(estimateFtp(list, today())) } });
  });
  app.get('/api/workout/:date', async (req, res) => {
    const d = E.parseDate(req.params.date) && (await see(store.state(), monday(req.params.date))).json.days.find(d => d.date === req.params.date);
    if (!d || !d.segments.length) throw new UserError('There is no session to download on that day.', 404);
    if (req.query.type === 'fit') return res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${fileName(d)}"` }).send(fitFor(d, E.wayFor(store.state().profile, req.query.by), clock()));
    res.set({ 'Content-Type': 'application/xml', 'Content-Disposition': `attachment; filename="${d.date}-${d.kind}.zwo"` }).send(zwoFor(d));
  });
  app.get('/api/calendar', async (req, res) => {
    const week = monday(req.query.week);
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="rides-${week}.ics"` }).send(icsFor((await see(store.state(), week)).json.days, clock(), E.wayFor(store.state().profile, req.query.by)));
  });
  // A Garmin plugged in by USB gets this week's and next week's sessions put straight on it.
  app.get('/api/device', async (req, res) => res.json({ devices: (await device.find()).map(d => d.name) }));
  app.post('/api/device', async (req, res) => {
    const [to] = await device.find(), state = store.state(), a = E.mondayOf(today()), way = E.wayFor(state.profile, req.body?.by);
    if (!to) throw new UserError('No Garmin was found. Plug it in, wait until it shows up as a drive, and try again.', 404);
    const days = (await Promise.all([a, E.addDays(a, 7)].map(w => see(state, w)))).flatMap(v => v.json.days).filter(d => !d.past && !d.fixed && d.steps.length);
    await device.put(to, days.map(d => [fileName(d), fitFor(d, way, clock())]));
    res.json({ name: to.name, count: days.length });
  });
  app.delete('/api/rides/:id', (req, res) => { store.removeRide(+req.params.id); res.json(rideList()); });

  let suggested = [];
  const settings = () => ({
    feeds: store.feeds().map(f => ({ id: f.id, name: f.name, link: !!f.url, host: f.url ? new URL(f.url).host : null, fetched: f.fetched, error: f.error })),
    sources: SOURCES.map(({ id, name, type, ai }) => ({ ...store.getDoc('sync:' + id, {}), id, name, type, ai, sharing: shared().includes(id), stored: store.hasData(id), on: !!store.secrets()[id], busy: !!running[id] })),
    folders: store.getDoc('folders', []), suggested, sent: (({ auto, count, at, error }) => ({ auto: !!auto, count, at, error }))(store.getDoc('sent', {})), ai: { provider: provided().id, ready: aiReady(), options: PROVIDERS.map(p => ({ id: p.id, name: p.name, who: p.who, price: p.price, about: p.about, data: p.data, keys: p.keys, garmin: p.garmin, key: !!store.secrets()[p.secret] })) }, profile: store.state().profile,
  });
  app.get('/api/settings', async (req, res) => { suggested = await folders.suggest(store); res.json(settings()); });
  app.post('/api/feeds', async (req, res) => {
    const b = req.body ?? {}, name = String(b.name || 'Calendar').trim().slice(0, 60) || 'Calendar';
    if (store.feeds().length >= 12) throw new UserError('That is the most calendars you can add.');
    if (typeof b.ics === 'string' && b.ics) store.addFeed({ name, ics: calendar.checkIcs(b.ics) });
    else { const d = await calendar.download(String(b.url ?? '')); store.addFeed({ name, ...d }); }
    res.json(settings());
  });
  app.post('/api/feeds/refresh', async (req, res) => { await calendar.refresh(store, { force: true }); res.json(settings()); });
  app.delete('/api/feeds/:id', (req, res) => { store.removeFeed(+req.params.id); res.json(settings()); });
  // Connecting a service: a key is saved here, a sign-in goes through the service's own page and comes back to /connect.
  const known = id => { const s = source(id); if (!s) throw new UserError('That service isn’t available.', 404); return s; };
  const short = v => typeof v === 'string' ? v.trim().slice(0, 4000) : '';
  app.post('/api/sources/:id', async (req, res) => {
    const s = known(req.params.id), b = req.body ?? {};
    if (s.type === 'key') {
      const key = short(b.key); if (!key) throw new UserError(`Paste your ${s.name} key first.`);
      await s.api.check?.(key);
      store.setSecret(s.id, key);
      return res.json(settings());
    }
    const client = short(b.client), secret = short(b.secret); if (!client || !secret) throw new UserError('Paste both the client ID and the client secret.');
    res.json({ url: oauth.begin(s.id, s.api.oauth, { client, secret }, `http://localhost:${req.socket.localPort}/connect/${s.id}`) });
  });
  app.get('/connect/:id', async (req, res) => {
    const s = known(req.params.id), q = req.query; let note = 'connected';
    try {
      const t = await oauth.finish(s.id, s.name, s.api.oauth, { state: String(q.state ?? ''), code: typeof q.code === 'string' ? q.code : '' });
      await s.api.connected?.(t);
      store.setSecret(s.id, t);
      sync(s.id).catch(() => {}); // the page shows how it went
    } catch (e) { if (!(e instanceof UserError)) console.error(e); note = 'failed'; store.setDoc('sync:' + s.id, { ...store.getDoc('sync:' + s.id, {}), error: e instanceof UserError ? e.message : 'The sign-in failed.' }); }
    res.redirect(303, desktop ? '/signed-in.html' : `/?${note}=${s.id}#settings`); // the desktop app signs in through the rider's own browser
  });
  app.post('/api/sources/:id/sync', async (req, res) => { await sync(known(req.params.id).id); res.json(settings()); });
  app.post('/api/sources/:id/ai', (req, res) => {
    const s = known(req.params.id), on = req.body?.on === true, p = provided();
    if (on && s.ai !== 'ask') throw new UserError(`${s.name} data never goes to an AI.`);
    if (on && !p.garmin) throw new UserError(`${s.name} data can’t go to ${p.who}. Pick another AI below first.`);
    endOldConsent();
    const now = shared().filter(id => id !== s.id);
    setConsent(on ? [...now, s.id] : now);
    res.json(settings());
  });
  app.delete('/api/sources/:id', async (req, res) => {
    const s = known(req.params.id), had = store.secrets()[s.id], chat = consent().ever.includes(s.id);
    store.setSecret(s.id, '');
    await running[s.id]?.catch(() => {}); // a sync on its way would put data back
    if (had?.access) await Promise.resolve(s.api.disconnect?.(had)).catch(() => {});
    store.setSecret(s.id, ''); // a sync may also have saved a newer token
    const c = consent(); store.setDoc('sharing', { ...c, on: c.on.filter(id => id !== s.id), ever: c.ever.filter(id => id !== s.id) });
    sessions.dropPlans(store, s.id); // before forget, which also clears deleted data out of the file
    store.forget(s.id, { chat });
    if (s.id === 'intervals') store.setDoc('sent', {});
    res.json({ ...settings(), chatCleared: chat });
  });
  app.post('/api/send', async (req, res) => {
    if (typeof req.body?.auto === 'boolean') store.setDoc('sent', { ...store.getDoc('sent', {}), auto: req.body.auto });
    if (req.body?.auto !== false) await send({ force: true });
    res.json(settings());
  });
  app.post('/api/folders', async (req, res) => { await folders.add(store, req.body?.path); await folders.scan(store); suggested = await folders.suggest(store); res.json(settings()); });
  app.post('/api/folders/scan', async (req, res) => { await folders.scan(store); res.json(settings()); });
  app.delete('/api/folders', async (req, res) => { folders.remove(store, String(req.body?.path ?? '')); suggested = await folders.suggest(store); res.json(settings()); });
  app.post('/api/ai', async (req, res) => {
    const p = provider(req.body?.provider), key = req.body?.key;
    if (!p) throw new UserError('Pick one of the AI options.');
    if (typeof key === 'string') { const k = key.trim().slice(0, 4000); if (k) await coach.check(p, k); store.setSecret(p.secret, k); }
    store.setDoc('ai', { provider: p.id });
    endOldConsent();
    res.json(settings());
  });
  app.get('/api/places', async (req, res) => { const q = String(req.query.q ?? '').trim().slice(0, 80); res.json(q.length < 2 ? [] : await places(q)); });

  // One chat request at a time, so two tabs can't interleave answers.
  let chatting = false;
  app.post('/api/chat', async (req, res) => {
    const text = String(req.body?.text ?? '').trim().slice(0, 2000), week = monday(req.body?.week);
    if (!text) throw new UserError('Write a message first.');
    if (chatting) throw new UserError('The AI is still answering the last message.', 409);
    chatting = true;
    const stop = new AbortController();
    res.on('close', () => { if (!res.writableEnded) stop.abort(); });
    let id;
    try {
      endOldConsent();
      const state = store.state(), a = E.mondayOf(today());
      const closed = store.messages().filter(m => m.state === 'open');
      closed.forEach(m => store.setMessage(m.id, { changes: m.changes, from: m.from, state: 'no', notes: applyChanges(state, m.changes, ctx(), AI_OPS).notes }));
      id = store.addMessage('me', text);
      const p = provided(), share = shared(), may = allowed(share), seen = stateFor(state, may), only = { may }, kept = withheld().map(s => s.name), history = store.messages().filter(m => m.id > consent().from);
      const list = store.rides(E.addDays(today(), -400)).filter(r => may(r.source, r.via)).map(r => withLoad(r, seen.profile)), fit = fitness(list, today()), whole = !kept.length && list.length === store.rides(E.addDays(today(), -400)).length, last = fit.series.at(-1), plans = planned();
      const extra = {
        shared_services: share.map(id => source(id).name), connected_but_not_shared_with_you: kept,
        fitness: last && { fitness: last.fitness, fatigue: last.fatigue, form: fit.form, days_of_history: fit.history },
        recent_rides: list.slice(0, 10).map(r => ({ date: r.date, name: r.name, minutes: r.min, km: r.km, load: r.load, average_heart_rate: r.hr, normalised_power: r.np, felt: r.effort ?? null, ...(whole && !plans[r.date]?.from?.some(f => !may(f.source, f.via)) ? { planned: plans[r.date] && { kind: plans[r.date].kind, min: plans[r.date].min } } : {}) })),
      };
      const out = await ask({ provider: p, key: store.secrets()[p.secret], signal: stop.signal, messages: coach.buildMessages(history, (await see(seen, a, only)).json, (await see(seen, E.addDays(a, 7), only)).json, extra, p.turns) });
      if (stop.signal.aborted) throw new UserError('Stopped.', 499);
      if (share.some(id => !shared().includes(id))) throw new UserError('You stopped sharing some data, so that answer was dropped.', 409);
      const useful = applyChanges(store.state(), out.changes, ctx(), AI_OPS).count > 0;
      store.addMessage('ai', out.reply || 'Here is what I suggest.', useful ? { changes: out.changes, from: share.map(id => ({ source: id })), state: 'open' } : null);
    } catch (e) {
      if (id) store.dropMessage(id); // the page keeps the text so it can be sent again
      throw e;
    } finally { chatting = false; }
    await answer(res, week);
  });
  app.post('/api/chat/:id', async (req, res) => {
    const m = store.message(+req.params.id), week = monday(req.body?.week);
    if (m?.state !== 'open') throw new UserError('That suggestion has already been answered.', 409);
    const r = applyChanges(store.state(), m.changes, ctx(), AI_OPS), use = req.body?.use === true;
    store.setMessage(m.id, { changes: m.changes, from: m.from, state: use ? 'used' : 'no', notes: r.notes });
    // An answer from before version 0.4 doesn't say what the AI had seen, so it counts as everything ever shared.
    if (use) await change(week, res, s => markOrigins(s, r.state, { ai: m.from ?? consent().ever.map(id => ({ source: id })) })); else await answer(res, week);
  });
  app.delete('/api/chat', async (req, res) => { store.clearMessages(); await answer(res, monday(req.query.week)); });

  app.get('/api/export', (req, res) => {
    res.set('Content-Disposition', `attachment; filename="ride-planner-${today()}.json"`);
    res.json({ exported: clock().toISOString(), plan: store.state(), rides: store.rides(), nights: store.nights(), planned: planned(), answers: store.getDoc('answers', {}), calendars: store.feeds().map(f => ({ name: f.name, ics: f.ics })), chat: store.messages(1e9) });
  });
  app.post('/api/wipe', async (req, res) => { if (req.body?.sure !== true) throw new UserError('Not confirmed.'); for (const s of SOURCES) store.setSecret(s.id, ''); await Promise.allSettled(Object.values(running)); store.wipe(); store.setDoc('origins', 1); res.json({}); });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((e, req, res, next) => {
    if (res.headersSent || res.destroyed) return;
    const known = e instanceof UserError;
    if (!known && !(e.status >= 400 && e.status < 500)) console.error(e);
    res.status(known ? e.status : e.status ?? 500).json({ error: known ? e.message : e.status === 413 ? 'That file is too large.' : 'Something went wrong. Try again.', code: e.code });
  });
  return app;
}
