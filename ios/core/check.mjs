// Runs the packed script the way the iPhone does: a bare JavaScript engine with only `host` in it.
// Everything outside is faked here, and all data is made up.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { connect } from 'node:net';
import vm from 'node:vm';
import * as E from '../../shared/engine.js';
import * as coach from '../../server/coach.js';
import { provider } from '../../server/providers.js';
import { createApp } from '../../server/app.js';
import { createDoor } from '../../server/door.js';
import { open, seal } from '../../server/seal.js';
import { openStore } from '../../server/store.js';

const code = readFileSync(new URL('../RidePlanner/Resources/core.js', import.meta.url), 'utf8');
const today = E.iso(new Date()), monday = E.mondayOf(today), next = E.addDays(monday, 7);

function phone({ net = () => ({ status: 404, text: '' }), events = [] } = {}) {
  const db = new DatabaseSync(':memory:'), waiting = new Map(), sent = [], logs = []; let secrets = '', id = 0;
  const host = {
    log: (k, t) => logs.push(t), uuid: () => randomUUID().toUpperCase(),
    secrets: () => secrets, saveSecrets: s => { secrets = s; },
    sql(mode, sql, args) {
      try {
        if (mode === 'exec') { db.exec(sql); return '{}'; }
        const q = db.prepare(sql), a = JSON.parse(args);
        return JSON.stringify(mode === 'rows' ? { rows: q.all(...a) } : q.run(...a));
      } catch (e) { return JSON.stringify({ error: e.message }); }
    },
    events: (from, to) => JSON.stringify(events.filter(e => e.start < to && e.end > from)),
    timer: (n, ms) => { setTimeout(() => ctx.__timer(n), ms).unref(); },
    fetch(n, json) { const r = JSON.parse(json); sent.push(r); Promise.resolve(net(r)).then(x => x && ctx.__fetched(n, JSON.stringify({ headers: {}, ...x }))); },
    stopFetch() {},
    // What Swift does in Core/Wire.swift, with the same layout.
    seal: (k, text, about) => Buffer.from(k, 'base64').length === 32 ? seal(Buffer.from(k, 'base64').toString('base64url'), text, about) : null,
    unseal: (k, sealed, about) => open(Buffer.from(k, 'base64').toString('base64url'), sealed, about),
    talk(n, json) { const { port, text, hosts, wait } = JSON.parse(json); assert.ok(hosts.length && wait > 0); let got = ''; const s = connect(port, '127.0.0.1', () => s.write(text + '\n')); s.on('data', d => { got += d; }).on('end', () => ctx.__talked(n, got.trim())).on('error', () => ctx.__talked(n, null)); },
    answer: (n, status, body, type) => { const f = waiting.get(n); waiting.delete(n); f({ status, type, json: type === 'application/json' ? JSON.parse(body) : body }); },
  };
  const ctx = vm.createContext({ host });
  for (const k of ['fetch', 'setTimeout', 'URL', 'structuredClone', 'TextEncoder', 'process', 'Buffer', 'console']) if (k !== 'console') assert.equal(vm.runInContext('typeof ' + k, ctx), 'undefined', k);
  vm.runInContext(code, ctx);
  const raw = (method, url, body, binary = false) => { const n = ++id; return { id: n, done: new Promise(ok => { waiting.set(n, ok); ctx.planner.call(n, method, url, body, binary); }) }; };
  const call = async (method, url, body) => { const r = await raw(method, url, body === undefined ? null : JSON.stringify(body)).done; assert.equal(r.status, 200, JSON.stringify(r.json) + logs.join()); return r.json; };
  const setup = () => call('POST', '/api/change', { changes: [{ op: 'profile', ftp: 240, power: true, trainer: true }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'add_goal', type: 'rest', target: 1 }, { op: 'finish_setup' }] });
  return { db, sent, logs, ctx, raw, call, setup, secrets: () => secrets };
}
const at = (date, h, m = 0) => +E.parseDate(date) + (h * 60 + m) * 6e4;

test('travel to events away from home is kept free, and the phone tells them apart as the computer does', async () => {
  const day = E.addDays(next, 1), p = phone({ events: [{ id: 'a', title: 'Lecture', start: at(day, 9), end: at(day, 17), allDay: false, away: true, calendar: 'University' }, { id: 'b', title: 'Call', start: at(E.addDays(next, 2), 9), end: at(E.addDays(next, 2), 17), allDay: false, away: false, calendar: 'University' }] });
  await p.setup();
  const set = fields => p.call('POST', '/api/change', { week: next, changes: [{ op: 'profile', ...fields }] });
  const v = await set({ travel: 40, cycleIn: false, wet: 'none', dark: true, indoorMax: 90 }), [, tue, wed] = v.days;
  assert.deepEqual([tue.events[0].away, wed.events[0].away], [true, false]);
  assert.deepEqual(tue.trips.map(t => [t.start, t.end]), [[500, 540], [1020, 1060]]); assert.equal(wed.trips, undefined);
  assert.deepEqual(Object.keys(v.around).sort(), ['indoors', 'outside', 'town', 'travel', 'weekday']);
  const w = await p.call('POST', '/api/change', { week: next, changes: [{ op: 'mark_away', id: tue.events[0].id, away: false }] });
  assert.equal(w.days[1].trips, undefined);
  assert.equal((await set({ travel: 0 })).profile.travel, null);
  assert.deepEqual(p.logs, []);
  // The place stays in Swift, so the rule is written there too. Both must read the same.
  const read = (file, rule) => readFileSync(new URL(file, import.meta.url), 'utf8').match(rule)[1];
  assert.equal(read('../RidePlanner/Core/PhoneCalendar.swift', /online = #"(.+)"#/), read('../../server/calendar.js', /ONLINE = \/(.+)\/i;/));
});

test('the week is built from the iPhone calendar by the shared rules', async () => {
  const day = E.addDays(next, 2), p = phone({ events: [
    { id: 'a', title: 'Lecture', start: at(day, 9), end: at(day, 17), allDay: false, away: true, calendar: 'University' },
    { id: 'b', title: 'Trip', start: at(E.addDays(next, 3), 0), end: at(E.addDays(next, 4), 0) - 1000, allDay: true, calendar: 'Home' },
    { id: 'c', title: 'Night shift', start: at(E.addDays(next, 4), 22), end: at(E.addDays(next, 5), 6), allDay: false, calendar: 'Work' }] });
  assert.equal((await p.call('GET', '/api/view')).setup, false);
  await p.setup();
  const v = await p.call('GET', '/api/view?week=' + next), wed = v.days[2];
  assert.equal(v.days.length, 7);
  assert.deepEqual([wed.events[0].title, wed.events[0].start, wed.events[0].end], ['Lecture', 540, 1020]);
  if (wed.start != null) assert.ok(wed.start + wed.min <= 510 || wed.start >= 1050);
  assert.equal(v.days[3].events[0].allDay, true); assert.equal(v.days[4].events[0].end, 1440); assert.equal(v.days[5].events[0].end, 360);
  const w = await p.call('POST', '/api/change', { week: next, changes: [{ op: 'mark_event', id: wed.events[0].id, draining: true }] });
  assert.equal(w.days[2].events[0].draining, true);
  assert.deepEqual(p.logs, []);
});

test('changes, swaps and undo', async () => {
  const p = phone(); await p.setup();
  const v = await p.call('POST', '/api/change', { week: next, changes: [{ op: 'set_session', date: next, kind: 'vo2' }, { op: 'set_session', date: E.addDays(next, 3), kind: 'rest' }] });
  assert.equal(v.days[0].kind, 'vo2'); assert.ok(v.days[0].locked);
  const s = await p.call('POST', '/api/swap', { week: next, a: next, b: E.addDays(next, 3) });
  assert.deepEqual([s.days[0].kind, s.days[3].kind], ['rest', 'vo2']);
  assert.equal((await p.call('POST', '/api/undo', { week: next })).days[0].kind, 'vo2');
  const bad = await p.raw('POST', '/api/swap', '{"a":"x"}').done;
  assert.equal(bad.status, 400); assert.match(bad.json.error, /can’t be swapped/);
  assert.equal((await p.raw('GET', '/api/nothing').done).status, 404);
});

const jwt = 'x.' + Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 86400 })).toString('base64url') + '.x';
function services(r) {
  if (/personal-api-key\/token/.test(r.url)) return { status: 200, text: jwt };
  if (/dailySleepSummaries/.test(r.url)) return { status: 200, text: JSON.stringify([{ calendarDate: today, sleepTimeSeconds: 4.3 * 3600 }]) };
  if (/hrv-service/.test(r.url)) return { status: 200, text: JSON.stringify({ hrvSummaries: [{ calendarDate: today, lastNightAvg: 31, status: 'LOW' }] }) };
  if (/activities\/search/.test(r.url)) return { status: 200, text: JSON.stringify([{ activityId: 7, activityName: 'Secret Garmin loop', activityType: { typeKey: 'cycling' }, startTimeLocal: E.addDays(today, -1) + ' 09:00:00', duration: 3600, distance: 30000 }]) };
  if (/\/models/.test(r.url)) return { status: 200, text: '{"data":[]}' };
  if (/chat\/completions/.test(r.url)) return { status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ reply: 'Résumé: rest.', changes: [{ op: 'set_session', date: E.addDays(next, 1), kind: 'rest', minutes: 0 }] }) } }] }) };
  return { status: 404, text: '' };
}

test('Garmin data reaches an AI only after the switch is on, and never one that may train on it', async () => {
  const p = phone({ net: services }); await p.setup();
  await p.call('POST', '/api/sources/garmin', { key: 'made-up-garmin-key' });
  let s = await p.call('POST', '/api/sources/garmin/sync'), g = s.sources.find(x => x.id === 'garmin');
  assert.deepEqual([g.nights, g.hrv, g.rides, g.sharing], [3, 3, 1, false]);
  assert.equal((await p.call('GET', '/api/view')).check.sleep, 4.3);
  await p.call('POST', '/api/ai', { provider: 'groq', key: 'made-up-groq-key' });
  const chat = async () => { await p.call('POST', '/api/chat', { text: 'How am I doing?' }); return p.sent.findLast(r => /completions/.test(r.url)).body; };
  let body = await chat();
  assert.ok(!body.includes('Secret Garmin loop') && !body.includes('4.3'));
  const lines = await p.call('GET', '/phone/links?ref=' + (await p.call('GET', '/api/view')).links.ref); // the rider still sees their own
  assert.equal(lines.links.find(l => l.id === 'sleep').text, '4.3 hours');
  await p.call('POST', '/api/sources/garmin/ai', { on: true });
  body = await chat();
  assert.ok(body.includes('Secret Garmin loop') && body.includes('4.3'));
  await p.call('POST', '/api/ai', { provider: 'gemini', key: 'made-up-gemini-key' });
  assert.equal((await p.raw('POST', '/api/sources/garmin/ai', '{"on":true}').done).status, 400);
  body = await chat();
  assert.ok(!body.includes('Secret Garmin loop') && !body.includes('4.3'));
});

test('an FTP estimate from Garmin rides stays out of the AI while Garmin is off', async () => {
  const net = r => /activities\/search/.test(r.url) ? { status: 200, text: JSON.stringify([{ activityId: 8, activityName: 'Test', activityType: { typeKey: 'cycling' }, startTimeLocal: E.addDays(today, -1) + ' 09:00:00', duration: 3600, maxAvgPower_1200: 300 }]) } : services(r);
  const p = phone({ net }); await p.setup();
  await p.call('POST', '/api/sources/garmin', { key: 'made-up-garmin-key' }); await p.call('POST', '/api/sources/garmin/sync');
  assert.equal((await p.call('GET', '/api/trends')).ftp.estimate.watts, 285);
  assert.equal((await p.call('POST', '/api/estimate', { week: monday })).profile.ftp, 285);
  await p.call('POST', '/api/ai', { provider: 'groq', key: 'made-up-groq-key' });
  await p.call('POST', '/api/chat', { text: 'Hello' });
  assert.ok(!p.sent.findLast(r => /completions/.test(r.url)).body.includes('285'));
});

test('a suggestion changes nothing until it is applied', async () => {
  const p = phone({ net: services }); await p.setup();
  await p.call('POST', '/api/ai', { provider: 'groq', key: 'made-up-groq-key' });
  const v = await p.call('POST', '/api/chat', { week: next, text: 'I need Tuesday off' }), m = v.messages.at(-1);
  assert.equal(m.text, 'Résumé: rest.'); assert.equal(m.state, 'open'); assert.ok(!v.days[1].locked);
  assert.ok((await p.call('GET', '/phone/links?ref=' + (await p.call('GET', '/api/view')).links.ref)).links.length, 'an open suggestion leaves the lines alone');
  assert.ok((await p.call('POST', '/api/chat/' + m.id, { week: next, use: true })).days[1].locked);
});

test('keys stay out of the database, and deleting everything removes them', async () => {
  const p = phone({ net: services }); await p.setup();
  await p.call('POST', '/api/sources/garmin', { key: 'made-up-garmin-key' });
  assert.match(p.secrets(), /made-up-garmin-key/);
  assert.ok(!JSON.stringify(p.db.prepare('SELECT * FROM docs').all()).includes('made-up'));
  await p.call('POST', '/api/wipe', { sure: true });
  assert.equal(p.secrets(), '{}'); assert.equal((await p.call('GET', '/api/view')).setup, false);
});

test('stopping a chat leaves no message behind', async () => {
  const p = phone({ net: r => /completions/.test(r.url) ? null : services(r) }); await p.setup();
  await p.call('POST', '/api/ai', { provider: 'groq', key: 'made-up-groq-key' });
  const r = p.raw('POST', '/api/chat', '{"text":"Hello"}');
  await new Promise(ok => setTimeout(ok, 50)); p.ctx.planner.cancel(r.id);
  assert.equal((await r.done).status, 499); await new Promise(ok => setTimeout(ok, 20));
  assert.deepEqual((await p.call('GET', '/api/view')).messages, []);
});

test('the computer’s data file can be brought in', async () => {
  const a = phone(); await a.setup();
  await a.call('POST', '/api/rides', { date: E.addDays(today, -3), time: '08:00', min: 90, km: 40, effort: 'steady', name: 'Morning loop' });
  const file = (await a.raw('GET', '/api/export').done).json, b = phone();
  assert.equal((await b.call('POST', '/phone/import', file)).added, 1);
  const v = await b.call('GET', '/api/view'); assert.equal(v.setup, true); assert.equal(v.profile.ftp, 240);
  assert.equal((await b.call('GET', '/api/rides')).rides[0].name, 'Morning loop');
  assert.equal((await b.call('POST', '/phone/import', file)).added, 0);
  assert.equal((await b.raw('POST', '/phone/import', '{"plan":{}}').done).status, 400);
});

test('what came from a service stays marked when a file is brought in, and unmarked old files are treated with care', async () => {
  const ride = { source: 'garmin', ext: '9', start: E.addDays(today, -1) + 'T09:00', name: 'Loop', sport: 'cycling', bike: true, min: 60 };
  const plan = more => ({ v: 1, setup: true, profile: { ftp: 287, power: true, trainer: false, earliest: 390, latest: 1290, prefer: 'any', ...more }, goals: [{ id: 'g1', type: 'own', name: 'Secret goal' }], locks: { [next]: { kind: 'vo2', min: 55 } }, skips: {}, events: [], marks: {}, checks: { [today]: { sleep: 4.3 } } });
  const seen = async file => {
    const p = phone({ net: services }); await p.call('POST', '/phone/import', file);
    await p.call('POST', '/api/ai', { provider: 'gemini', key: 'made-up-gemini-key' }); await p.call('POST', '/api/chat', { text: 'Hello' });
    return p.sent.findLast(r => /completions/.test(r.url)).body;
  };
  const old = await seen({ plan: plan(), rides: [ride] });
  for (const s of ['287', '4.3', 'Secret goal']) assert.ok(!old.includes(s), s);
  assert.ok(!(await seen({ plan: plan({ ftpFrom: [{ source: 'garmin' }] }), rides: [ride], nights: [] })).includes('287'));
  const own = await seen({ plan: plan(), rides: [], nights: [] });
  for (const s of ['287', '4.3', 'Secret goal']) assert.ok(own.includes(s), s);
});

test('the connection lines follow the plan, and match what the computer version says', async () => {
  const p = phone(); await p.setup();
  await p.call('POST', '/api/change', { changes: [{ op: 'checkin', sleep: 4.5, legs: 'heavy' }] });
  assert.equal((await p.call('GET', '/api/view?week=' + next)).links, null);
  const { ref } = (await p.call('GET', '/api/view')).links;
  await p.call('POST', '/api/change', { changes: [{ op: 'checkin', sleep: 8 }] }); // a later plan doesn't change what belongs to this one
  const { links } = await p.call('GET', '/phone/links?ref=' + ref);
  assert.deepEqual(links.map(l => l.id), ['calendar', 'sleep', 'legs']);
  assert.ok(links.every(l => l.name && l.text && typeof l.turned === 'boolean'));
  assert.equal(links[1].text, '4.5 hours');
});

test('the Science page has everything the phone shows, and each reason’s link leads to a topic', async () => {
  const p = phone(); await p.setup();
  const s = await p.call('GET', '/api/science'), ids = s.topics.map(t => t.id);
  assert.deepEqual(Object.keys(s.levels).sort(), ['good', 'ours', 'some', 'weak']);
  for (const t of s.topics) { assert.ok(t.title && t.does && t.unsure && s.levels[t.level], t.id); for (const x of t.sources) assert.ok(x.authors && Number.isInteger(x.year) && x.about && URL.canParse(x.url) && typeof x.full === 'boolean', t.id); }
  for (const id of ['recovery', 'load', 'ftp', 'hard']) assert.ok(ids.includes(id), id);
  const links = (await p.call('GET', '/api/view')).days.flatMap(d => d.reasons).flatMap(r => r.slice(2));
  assert.ok(links.length); for (const id of links) assert.ok(ids.includes(id), id);
});

test('a ride file is read from its bytes', async () => {
  const start = Date.parse(E.addDays(today, -2) + 'T10:00:00Z');
  const pts = Array.from({ length: 700 }, (_, i) => `<trkpt lat="51.${String(5e4 + i * 5).padStart(6, '0')}" lon="0"><time>${new Date(start + i * 1000).toISOString()}</time><extensions><power>200</power></extensions></trkpt>`).join('');
  const p = phone(); await p.setup();
  const r = await p.raw('POST', '/api/rides/file', Buffer.from(`<?xml version="1.0"?><gpx><trk><name>Café loop</name><trkseg>${pts}</trkseg></trk></gpx>`).toString('base64'), true).done;
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.rides[0].name, 'Café loop'); assert.equal(r.json.rides[0].np, 200);
});

test('Claude is asked exactly as Anthropic’s own SDK asks it', async () => {
  for (const id of ['claude-haiku', 'claude-opus']) {
    const answer = { id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: '{"reply":"Hi","changes":[]}' }] };
    const p = phone({ net: r => /api.anthropic.com/.test(r.url) ? { status: 200, text: JSON.stringify(answer) } : { status: 404, text: '' } }); await p.setup();
    await p.call('POST', '/api/ai', { provider: id, key: 'made-up-claude-key' });
    const v = await p.call('POST', '/api/chat', { text: 'Hello' }); assert.equal(v.messages.at(-1).text, 'Hi');
    const mine = p.sent.at(-1), real = globalThis.fetch; let theirs;
    globalThis.fetch = async (url, o) => { theirs = { url: String(url), headers: Object.fromEntries(new Headers(o.headers)), body: JSON.parse(o.body) }; return new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } }); };
    try { await coach.ask({ provider: provider(id), key: 'made-up-claude-key', messages: JSON.parse(mine.body).messages }); } finally { globalThis.fetch = real; }
    const low = Object.fromEntries(Object.entries(mine.headers).map(([k, x]) => [k.toLowerCase(), x]));
    assert.equal(mine.url, theirs.url); assert.deepEqual(JSON.parse(mine.body), theirs.body);
    for (const h of ['authorization', 'anthropic-version', 'anthropic-beta', 'content-type']) assert.equal(low[h], theirs.headers[h], h);
  }
});

test('the phone links to the real computer code, and both then show the same week', async () => {
  const store = openStore(':memory:'), door = createDoor({ port: 0 }), app = createApp(store, { background: false, phones: true, weather: async () => ({}), door, device: 'My PC' });
  try {
    const p = phone({ events: [{ id: 'a', title: 'Shift', start: at(next, 9), end: at(next, 17), allDay: false, calendar: 'Work', away: true }] }); await p.setup();
    store.save({ ...store.state(), setup: true, goals: [{ id: 'g1', type: 'hours', target: 4 }] });
    const { code } = await app.link.wait();
    const l = await p.call('POST', '/phone/link', { code, keep: 'computer' });
    assert.deepEqual([l.on, l.name, l.error], [true, 'My PC', null]); assert.ok(JSON.parse(p.secrets()).link);
    const v = await p.call('GET', '/api/view?week=' + next); assert.equal(v.goals[0].target, 4); assert.equal(v.profile.ftp, null);
    await p.call('POST', '/api/change', { changes: [{ op: 'profile', ftp: 233 }] });
    assert.equal((await p.call('POST', '/phone/link/sync')).error, null); assert.equal(store.state().profile.ftp, 233);
    assert.equal(store.getDoc('peer:events').days[next][0].title, 'Shift');
    const s = await p.call('GET', '/api/settings'); assert.equal(s.link.on, true); assert.ok(s.sources.every(x => typeof x.borrowed === 'boolean'));
    assert.equal((await p.call('DELETE', '/api/link')).on, false); assert.equal(app.link.view().on, false); assert.deepEqual(p.logs, []);
  } finally { door.close(); store.close(); }
});
