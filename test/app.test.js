import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import test, { after, before } from 'node:test';
import * as E from '../shared/engine.js';
import { createApp } from '../server/app.js';
import { applyChanges } from '../server/change.js';
import { Answer, ask, readAnswer, toChange } from '../server/coach.js';
import { PROVIDERS, provider } from '../server/providers.js';
import { eventsFor } from '../server/calendar.js';
import { readActivities, readHrv, readSleep } from '../server/garmin.js';
import { find } from '../server/device.js';
import { icsFor, zwoFor } from '../server/files.js';
import { fitFor } from '../server/fit.js';
import FitModule from 'fit-file-parser';
import { best20, estimateFtp, fitness, loadSummary, normalizedPower, rideFromFit, readFit, readRideFile, withLoad } from '../server/rides.js';
import { bringIn, dropPlans } from '../server/sessions.js';
import { NAME } from '../server/name.js';
import { start } from '../server/start.js';
import { guidedRide, outcome } from '../public/session.js';
import { at, clock, startOf, total } from '../public/session-clock.js';
import { freshState, openStore } from '../server/store.js';
import { readForecast } from '../server/weather.js';
import { buildWeek } from '../server/week.js';

process.env.TZ = 'Europe/London'; // the made-up days are in British time

const now = new Date(2027, 0, 19, 7, 30); // a Tuesday
const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:test
BEGIN:VTIMEZONE
TZID:GMT Standard Time
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0000
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T010000
TZOFFSETFROM:+0000
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:lecture
SUMMARY:Lecture <b>x</b>
DTSTART;TZID=GMT Standard Time:20260922T100000
DTEND;TZID=GMT Standard Time:20260922T120000
RRULE:FREQ=WEEKLY;UNTIL=20270601T000000Z;BYDAY=TU
EXDATE;TZID=GMT Standard Time:20270126T100000
END:VEVENT
BEGIN:VEVENT
UID:free
SUMMARY:Tentative thing
DTSTART:20270119T140000Z
DTEND:20270119T150000Z
X-MICROSOFT-CDO-BUSYSTATUS:FREE
END:VEVENT
BEGIN:VEVENT
UID:day
SUMMARY:Reading week
DTSTART;VALUE=DATE:20270120
DTEND;VALUE=DATE:20270122
END:VEVENT
BEGIN:VEVENT
UID:night
SUMMARY:Night shift
DTSTART:20270122T220000Z
DTEND:20270123T060000Z
END:VEVENT
END:VCALENDAR`.replace(/\n/g, '\r\n');

let base, server, store, aiAnswer, aiSaw;
before(async () => {
  store = openStore(':memory:');
  const app = createApp(store, { clock: () => now, weather: async () => ({ '2027-01-21': { rain: true, ice: false } }), background: false, ask: async o => { aiSaw = o; if (aiAnswer instanceof Error) throw aiAnswer; return aiAnswer; } });
  server = await new Promise(ok => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  server.unref();
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); store.close(); });
const call = async (path, body, method = body === undefined ? 'GET' : 'POST') => { const r = await fetch(base + '/api/' + path, { method, headers: { 'x-ride-planner': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const change = (...changes) => call('change', { changes });

test('other sites and other host names are refused', async () => {
  assert.equal((await fetch(base + '/api/wipe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sure":true}' })).status, 403);
  const status = await new Promise(ok => http.get({ port: server.address().port, host: '127.0.0.1', path: '/api/view', headers: { host: 'evil.example' } }, r => { r.resume(); ok(r.statusCode); }));
  assert.equal(status, 403);
  assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
});
test('setup, a check-in, swaps and undo', async () => {
  let v = await call('view'); assert.equal(v.setup, false);
  v = await change({ op: 'profile', ftp: 250, power: true, trainer: true }, { op: 'add_goal', type: 'ftp', target: 270 }, { op: 'add_goal', type: 'hours', target: 7 }, { op: 'finish_setup' });
  assert.ok(v.setup); assert.equal(v.goals.length, 2); assert.equal(v.canUndo, false); assert.equal(v.days[1].today, true);
  v = await change({ op: 'checkin', sleep: 4, hrv: 'low', legs: 'heavy' }); assert.ok(v.check.score < 45); assert.equal(v.days[1].hard, false);
  v = await call('undo', {}); assert.equal(v.check.score, null);
  const long = v.days.find(d => d.kind === 'long'), rest = v.days.find(d => d.kind === 'rest' && !d.past);
  v = await call('swap', { a: long.date, b: rest.date }); assert.equal(v.days.find(d => d.date === rest.date).kind, 'long');
  assert.equal((await call('swap', { a: '2027-01-18', b: rest.date })).status, 400);
  v = await call('undo', {}); assert.equal(v.days.find(d => d.date === long.date).kind, 'long');
});
test('a linked calendar: repeats, exceptions, free time, all-day and overnight events', async () => {
  let s = await call('feeds', { name: 'Uni', ics: ICS }); assert.equal(s.feeds.length, 1);
  const e = eventsFor(store, ['2027-01-19', '2027-01-20', '2027-01-21', '2027-01-22', '2027-01-23', '2027-01-26']);
  assert.deepEqual(e['2027-01-19'].map(x => [x.title, x.start, x.end]), [['Lecture <b>x</b>', 600, 720]]);
  assert.equal(e['2027-01-26'].length, 0);
  assert.ok(e['2027-01-20'][0].allDay && e['2027-01-21'][0].allDay); assert.equal(e['2027-01-22'][0].end, 1440); assert.deepEqual([e['2027-01-23'][0].start, e['2027-01-23'][0].end], [0, 360]);
  let v = await call('view'); const id = v.days[1].events[0].id;
  v = await change({ op: 'mark_event', id, draining: true }); assert.ok(v.days[1].events[0].draining); assert.equal(v.days[1].hard, false);
  v = await change({ op: 'remove_event', id }); assert.equal(v.days[1].events.length, 0); assert.equal(v.days[1].ignored, 1);
  v = await change({ op: 'restore_events', date: '2027-01-19' }); assert.equal(v.days[1].events.length, 1);
  assert.equal((await call('feeds', { name: 'x', ics: '<html>' })).status, 400); assert.equal((await call('feeds', { name: 'x', url: 'http://a.b/c.ics' })).status, 400);
});
test('bad changes never reach the plan', () => {
  const s = freshState(), ctx = { today: '2027-01-19', calendar: [] };
  const r = applyChanges(s, [null, 5, { op: 'constructor' }, { op: '__proto__' }, { op: 'set_session', date: '2027-01-18', kind: 'long' }, { op: 'set_session', date: '2027-01-20', kind: 'toString' }, { op: 'set_session', date: '2027-01-20', kind: 'event' }, { op: 'add_event', date: '2027-01-20', start: '12:00', end: '11:00' }, { op: 'add_goal', type: 'hours', target: 'x' }, { op: 'remove_goal', id: 'zz' }, { op: 'profile', ftp: 'abc', earliest: '22:00', latest: '06:00' }], ctx);
  assert.equal(r.count, 0); assert.deepEqual(r.state, s);
  assert.equal(applyChanges(s, 'nope', ctx).count, 0);
});
test('the AI only suggests, and Apply uses the suggestion once', async () => {
  aiAnswer = { reply: 'Let’s ease off.', changes: [{ op: 'add_event', date: '2027-01-22', title: 'Exam', start: '09:00', end: '12:00', draining: true }, { op: 'finish_setup' }] };
  let v = await call('chat', { text: 'exam friday' }); const m = v.messages.at(-1);
  assert.equal(m.state, 'open'); assert.equal(m.notes.length, 1); assert.ok(!v.days[4].events.some(e => e.title === 'Exam'));
  assert.match(aiSaw.messages.at(-1).content[0].text, /recovery_out_of_100/); assert.equal(aiSaw.messages.at(-1).content[1].text, 'exam friday');
  v = await call('chat/' + m.id, { use: true }); assert.ok(v.days[4].events.some(e => e.title === 'Exam')); assert.equal(v.messages.at(-1).state, 'used');
  assert.equal((await call('chat/' + m.id, { use: true })).status, 409);
  const n = v.messages.length; aiAnswer = new Error('boom'); assert.equal((await call('chat', { text: 'x' })).status, 500);
  assert.equal((await call('view')).messages.length, n);
});
test('AI answers are translated field by field', () => {
  const blank = { op: 'checkin', id: '', type: '', name: '', target: 0, date: '', start: '', end: '', title: '', kind: '', minutes: 0, flag: '', sleep: 0, hrv: '', legs: '', ftp: 0, power: '', trainer: '' };
  assert.deepEqual(toChange({ ...blank, sleep: 5, legs: 'heavy' }), { op: 'checkin', legs: 'heavy', sleep: 5 });
  assert.deepEqual(toChange({ ...blank, op: 'add_goal', type: 'hours', target: 5, flag: 'yes' }), { op: 'add_goal', type: 'hours', target: 5, first: true });
  assert.ok(Answer.safeParse({ reply: 'x', changes: [blank] }).success);
});
test('rides: load, duplicates and deleting', async () => {
  let r = await call('rides', { date: '2027-01-18', time: '13:00', min: 60, np: 200, name: 'Loop' }); assert.equal(r.rides[0].load, 64);
  assert.equal((await call('rides', { date: '2027-02-18', time: '13:00', min: 60 })).status, 400);
  store.addRide({ source: 'garmin', ext: '1', start: '2027-01-18T13:01', name: 'Same ride', sport: 'road_biking', bike: true, min: 61 });
  r = await call('rides'); assert.equal(r.rides.length, 1); assert.equal(r.rides[0].name, 'Same ride');
  const v = await call('view'); assert.equal(v.days[0].min, 61);
  assert.equal((await call('rides/' + r.rides[0].id, undefined, 'DELETE')).rides.length, 0);
  const p = { ftp: 250, maxHr: 190 }; assert.equal(withLoad({ start: '2027-01-01T10:00', min: 60, hr: 171 }, p).load, 100);
  const list = Array.from({ length: 35 }, (_, i) => ({ date: new Date(Date.UTC(2027, 0, 18 - i)).toISOString().slice(0, 10), load: i < 7 ? 100 : 50 }));
  assert.deepEqual(loadSummary(list, '2027-01-19'), { week: 700, usual: 350, state: 'heavy' });
  assert.equal(normalizedPower(Array(1200).fill(200)), 200);
});
test('fit files: summary fields, and junk is refused', async () => {
  const r = rideFromFit({ sessions: [{ start_time: '2027-01-17T09:00:00Z', total_timer_time: 5400, total_distance: 45.04, avg_heart_rate: 140, normalized_power: 190, sport: 'cycling' }], records: [] });
  assert.deepEqual([r.min, r.km, r.np, r.hr, r.bike], [90, 45, 190, 140, true]);
  await assert.rejects(readFit(Buffer.from('hello world, not a fit file')), /readable/);
  await assert.rejects(readFit(Buffer.from('PK\x03\x04junkjunkjunkjunk')), /zip|\.fit/);
});
test('Garmin answers are read whatever they are wrapped in', () => {
  assert.deepEqual(readSleep({ dailySleepDTOs: [{ calendarDate: '2027-01-19', sleepTimeSeconds: 27000 }] }), [{ date: '2027-01-19', sleep: 7.5 }]);
  assert.deepEqual(readHrv({ hrvSummaries: [{ calendarDate: '2027-01-19', status: 'UNBALANCED', lastNightAvg: 52 }, { calendarDate: '2027-01-18', status: 'NONE' }] }), [{ date: '2027-01-19', ms: 52, hrv: 'unbalanced' }]);
  const a = readActivities([{ activityId: 9, activityName: 'Leeds', startTimeLocal: '2027-01-18 13:00:05', duration: 3600.4, distance: 30123, averageHR: 141, normPower: 201, activityType: { typeKey: 'road_biking' } }, { activityId: 10, startTimeLocal: '2027-01-18 08:00:00', duration: 1800, activityType: { typeKey: 'running' } }, { junk: 1 }]);
  assert.equal(a.length, 2); assert.deepEqual([a[0].start, a[0].min, a[0].km, a[0].bike, a[1].bike], ['2027-01-18T13:00', 60, 30.1, true, false]);
});
test('keys are never sent to the page or put in an export', async () => {
  store.setSecret('groq', 'ak-secret'); const s = await call('sources/garmin', { key: 'gk-secret' }); store.setSecret('polar', { client: 'c', secret: 'x-secret', access: 'a-secret' }); assert.ok(s.sources[0].on && s.ai.options.find(o => o.id === 'groq').key);
  for (const p of ['settings', 'view', 'export', 'rides']) assert.ok(!(await (await fetch(base + '/api/' + p)).text()).includes('secret'), p);
  for (const k of ['garmin', 'groq', 'polar']) store.setSecret(k, '');
});
test('forecast', () => assert.deepEqual(readForecast({ daily: { time: ['2027-01-20'], precipitation_sum: [7], precipitation_hours: [3], temperature_2m_max: [1] } }), { '2027-01-20': { rain: true, ice: true } }));

test('Garmin data reaches the AI only while sharing is on', async () => {
  await call('wipe', { sure: true });
  await change({ op: 'profile', ftp: 250 }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  store.setNight('garmin', '2027-01-19', { sleep: 3.3, hrv: 'low', ms: 41 });
  for (let i = 1; i < 40; i++) store.addRide({ source: 'garmin', ext: 'g' + i, start: `${new Date(Date.UTC(2027, 0, 19 - i)).toISOString().slice(0, 10)}T17:00`, name: 'Secret Garmin loop', sport: 'cycling', bike: true, min: 61, hr: 150, np: 211, best20: 263 });
  await call('rides', { date: '2027-01-17', time: '08:00', min: 45, name: 'Typed ride' });
  const sent = () => JSON.stringify(aiSaw.messages), data = () => JSON.parse(aiSaw.messages.at(-1).content[0].text.split('\n')[1]);
  aiAnswer = { reply: 'Your HRV was 41.', changes: [] };
  let v = await call('chat', { text: 'one' });
  assert.deepEqual(v.withheld, ['Garmin']); assert.ok(v.check.score < 45); // the rider's own screen still uses it
  for (const w of ['Secret Garmin loop', '3.3', '211', '"low"']) assert.ok(!sent().includes(w), w);
  assert.ok(sent().includes('Typed ride')); assert.equal(data().recovery_out_of_100, null); assert.equal(data().recent_rides[0].planned, undefined);
  assert.ok(data().this_week.days.filter(d => d.ridden_minutes).length === 0);
  assert.equal((await call('sources/garmin/ai', { on: true })).sources[0].sharing, true);
  await call('chat', { text: 'two' }); assert.ok(sent().includes('Secret Garmin loop') && sent().includes('one')); assert.ok(data().fitness.fitness > 0);
  assert.equal((await call('sources/garmin/ai', { on: 'yes' })).sources[0].sharing, false);
  await call('chat', { text: 'three' });
  for (const w of ['Secret Garmin loop', 'two', 'HRV was 41']) assert.ok(!sent().includes(w), w);
  // Switching off while an answer is on its way drops that answer.
  await call('sources/garmin/ai', { on: true });
  const real = aiAnswer; let go; aiAnswer = new Promise(ok => { go = ok; });
  const wait = call('chat', { text: 'four' }); await new Promise(ok => setTimeout(ok, 50)); await call('sources/garmin/ai', { on: false }); go(real);
  assert.equal((await wait).status, 409); assert.ok(!(await call('view')).messages.some(m => m.text === 'four'));
  aiAnswer = real;
  // Disconnecting removes everything that came from Garmin, and nothing else.
  assert.equal((await call('sources/garmin', undefined, 'DELETE')).sources[0].stored, false);
  const r = await call('rides'); assert.deepEqual(r.rides.map(x => x.name), ['Typed ride']);
  v = await call('view'); assert.deepEqual([v.withheld.length, v.check.score, v.messages.length, v.goals.length], [0, null, 0, 1]);
});
test('Garmin numbers never move into a ride marked as something else', () => {
  store.addRide({ source: 'garmin', ext: 'z', start: '2027-01-10T10:00', name: 'G', bike: true, min: 60, np: 222, best20: 270 });
  store.addRide({ source: 'file', start: '2027-01-10T10:01', name: 'F', bike: true, min: 60 });
  const r = store.rides('2027-01-10', '2027-01-11'); assert.equal(r.length, 1); assert.deepEqual([r[0].source, r[0].np, r[0].best20], ['file', undefined, undefined]);
});
test('trends, FTP estimate and ride reviews', async () => {
  const list = Array.from({ length: 200 }, (_, i) => ({ date: new Date(Date.UTC(2027, 0, 19 - i)).toISOString().slice(0, 10), load: 50 }));
  const f = fitness(list, '2027-01-19'); assert.equal(f.series.length, 91); assert.ok(Math.abs(f.series.at(-1).fitness - 50) < 1 && Math.abs(f.form) <= 1);
  assert.deepEqual(fitness([], '2027-01-19'), { series: [], form: null, history: 0 });
  assert.equal(best20([...Array(600).fill(100), ...Array(1200).fill(300), ...Array(600).fill(100)]), 300); assert.equal(best20(Array(900).fill(300)), null);
  assert.equal(estimateFtp([{ bike: true, best20: 300, date: '2027-01-01', name: 'x' }, { bike: true, best20: 400, date: '2026-01-01', name: 'old' }], '2027-01-19').watts, 285);
  let v = await call('view'); const planned = v.days[1];
  await call('rides', { date: '2027-01-19', time: '06:30', min: 200, name: 'Big one', effort: 'hard' });
  const r = (await call('rides')).rides.find(x => x.name === 'Big one'); assert.ok(r.review.includes(planned.min ? 'longer than planned' : 'rest day'), r.review);
  assert.equal((await call('rides/' + r.id, { effort: 'easy' })).rides.find(x => x.id === r.id).effort, 'easy'); assert.equal((await call('rides/' + r.id, { effort: 'x' })).status, 400);
  const t = await call('trends'); assert.equal(t.days.length, 60); assert.ok(t.series.length);
  v = await call('view'); assert.equal(v.verdict.call, 'done');
});
test('downloads for the trainer and the calendar', async () => {
  const v = await call('view'), d = v.days.find(x => x.segments.length), z = await (await fetch(base + '/api/workout/' + d.date)).text();
  assert.match(z, /<workout_file>/); assert.equal([...z.matchAll(/Duration="(\d+)"/g)].reduce((a, m) => a + +m[1], 0), d.segments.reduce((a, s) => a + s[0], 0) * 60);
  assert.equal((await fetch(base + '/api/workout/2027-01-18')).status, 404);
  const c = await (await fetch(base + '/api/calendar')).text(); assert.equal(c.split('BEGIN:VEVENT').length - 1, v.days.filter(x => !x.past && x.start != null).length); assert.ok(c.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
  assert.match(zwoFor({ ...d, target: 'a < b & "c"' }), /a &lt; b &amp; &quot;c&quot;/); assert.match(icsFor([], now), /END:VCALENDAR/);
});

test('an FTP estimate and swapped days made with a service’s data stay hidden from the AI until that service is shared', async () => {
  await call('wipe', { sure: true }); await change({ op: 'profile', ftp: 200, power: true }, { op: 'add_goal', type: 'hours', target: 7 }, { op: 'finish_setup' });
  store.setSecret('groq', 'k'); await call('ai', { provider: 'groq' }); aiAnswer = { reply: 'Hello.', changes: [] };
  store.addRide({ source: 'garmin', ext: 'e1', start: '2027-01-16T10:00', name: 'Hills', sport: 'cycling', bike: true, min: 90, np: 230, best20: 307 });
  store.setNight('garmin', '2027-01-19', { sleep: 7, hrv: 'balanced', ms: 60 });
  const seen = async () => { await call('chat', { text: 'hi' }); return JSON.parse(aiSaw.messages.at(-1).content[0].text.split('\n')[1]); }, days = d => d.this_week;
  let v = await call('estimate', {}); assert.equal(v.profile.ftp, 292);
  assert.equal((await seen()).rider.ftp, null); assert.ok(!JSON.stringify(aiSaw.messages).replace(/\\"id\\":\\"[^"]*/g, '').includes('292'));
  await change({ op: 'profile', ftp: 292, maxHr: 185 }); assert.equal((await seen()).rider.ftp, null); // saving the same form again changes nothing
  v = await call('view'); const long = v.days.find(d => d.kind === 'long' && !d.past), rest = v.days.find(d => d.kind === 'rest' && !d.past);
  const before = JSON.stringify(days(await seen())); await call('swap', { a: long.date, b: rest.date });
  assert.deepEqual(store.state().locks[rest.date].from[0], { source: 'garmin' }); assert.equal(JSON.stringify(days(await seen())), before);
  await call('sources/garmin/ai', { on: true }); const open = await seen(); assert.equal(open.rider.ftp, 292); assert.notEqual(JSON.stringify(days(open)), before);
  await call('sources/garmin/ai', { on: false }); await change({ op: 'profile', ftp: 280 }); assert.equal((await seen()).rider.ftp, 280); // typed by the rider
});
test('planned sessions that are kept, and answers from an AI that saw Garmin data, don’t reach an AI that may not see it', async () => {
  const start = async () => { await call('wipe', { sure: true }); await change({ op: 'profile', ftp: 200, power: true }, { op: 'add_goal', type: 'hours', target: 7 }, { op: 'finish_setup' }); store.setSecret('groq', 'k'); store.setSecret('google', 'k'); for (const p of PROVIDERS) store.setSecret(p.secret, 'k'); await call('ai', { provider: 'groq' }); store.setNight('garmin', '2027-01-19', { sleep: 4.3, hrv: 'low', ms: 40 }); aiAnswer = { reply: 'Hello.', changes: [] }; };
  const seen = async () => { await call('chat', { text: 'hi' }); return JSON.parse(aiSaw.messages.at(-1).content[0].text.split('\n')[1]); };
  await start(); let v = await call('view');
  const d = v.days.filter(x => !x.past && !x.fixed && x.min), before = JSON.stringify((await seen()).this_week), pin = (x, more) => change({ op: 'set_session', date: x.date, kind: x.kind, minutes: x.min, ...more });
  await pin(d[0]); await pin(d[1], { minutes: d[1].min + 15 }); await pin(d[1], { minutes: d[1].min + 30 }); await pin(d[1], { start: '08:00' });
  assert.ok(store.state().locks[d[1].date].from.length); assert.equal(JSON.stringify((await seen()).this_week), before);
  await change({ op: 'set_session', date: d[1].date, kind: d[1].kind === 'vo2' ? 'recovery' : 'vo2', minutes: 45 }); assert.equal(store.state().locks[d[1].date].from, undefined); assert.notEqual(JSON.stringify((await seen()).this_week), before); // a session the rider picked

  await start(); await call('sources/garmin/ai', { on: true });
  aiAnswer = { reply: 'Do this.', changes: [{ op: 'checkin', sleep: 4.3, hrv: 'low' }, { op: 'profile', ftp: 292 }, { op: 'add_goal', type: 'ftp', target: 311 }, { op: 'add_goal', type: 'own', name: 'Lift HRV above 41' }, { op: 'add_event', date: d[1].date, title: 'Nap, HRV 41', start: '14:00', end: '15:00' }, { op: 'set_session', date: d[1].date, kind: 'vo2', minutes: 45 }] };
  v = await call('chat', { text: 'help' }); v = await call('chat/' + v.messages.at(-1).id, { use: true }); assert.equal(v.profile.ftp, 292); assert.equal(v.check.sleep, 4.3); aiAnswer = { reply: 'Hello.', changes: [] };
  assert.equal((await seen()).rider.ftp, 292);
  await call('ai', { provider: 'gemini' }); const g = await seen(), all = JSON.stringify({ ...g, recent_chat: aiSaw.messages.slice(0, -1) }).replace(/"id":"[^"]*"/g, ''); // ids are random
  assert.equal(aiSaw.provider.id, 'gemini'); assert.deepEqual([g.rider.ftp, g.check_in.sleep_hours, g.check_in.hrv], [null, null, null]); for (const x of ['4.3', '292', '311', 'HRV above', 'Nap', '"fixed_by_rider":true']) assert.ok(!all.includes(x), x);
  await change({ op: 'checkin', sleep: 6 }); assert.equal((await seen()).check_in.sleep_hours, 6); assert.equal((await seen()).check_in.hrv, null);
});
test('after a service is disconnected, what the plan kept from it stays hidden', async () => {
  await call('wipe', { sure: true }); await change({ op: 'profile', ftp: 200, power: true }, { op: 'add_goal', type: 'hours', target: 7 }, { op: 'finish_setup' }); store.setSecret('groq', 'k'); await call('ai', { provider: 'groq' });
  store.setNight('garmin', '2027-01-19', { sleep: 4.3, hrv: 'low', ms: 40 }); let v = await call('view'); const d = v.days[1];
  await change({ op: 'set_session', date: d.date, kind: d.kind, minutes: d.min }); await call('sources/garmin', undefined, 'DELETE'); await call('view');
  await call('rides', { date: d.date, time: '06:30', min: 40, name: 'Spin' }); aiAnswer = { reply: 'Hello.', changes: [] }; await call('chat', { text: 'hi' });
  const r = JSON.parse(aiSaw.messages.at(-1).content[0].text.split('\n')[1]).recent_rides[0]; assert.equal(r.name, 'Spin'); assert.equal('planned' in r, false);
});
test('what version 0.3 saved without a source counts as the service’s', async () => {
  const s = openStore(':memory:'), st = freshState(); st.setup = true; st.profile.ftp = 292; st.locks['2027-01-20'] = { kind: 'vo2', min: 45 }; st.goals = [{ id: 'g1', type: 'ftp', target: 311 }]; st.checks['2027-01-19'] = { sleep: 4.3 }; s.setDoc('state', st);
  s.addRide({ source: 'garmin', ext: 'e1', start: '2027-01-16T10:00', name: 'Hills', sport: 'cycling', bike: true, min: 90, np: 230, best20: 307 });
  s.setDoc('sharing', { who: 'Groq', on: [], ever: ['garmin'], from: 0 }); s.setDoc('planned', { '2027-01-16': { kind: 'long', min: 90 } });
  createApp(s, { clock: () => now, background: false }); const got = s.state();
  assert.deepEqual(got.profile.ftpFrom, [{ source: 'garmin' }]); assert.deepEqual(got.locks['2027-01-20'].from, [{ source: 'garmin' }]); assert.deepEqual(got.goals[0].from, [{ source: 'garmin' }]); assert.deepEqual(got.checks['2027-01-19'].from.sleep, [{ source: 'garmin' }]); assert.deepEqual(s.getDoc('planned')['2027-01-16'].from, [{ source: 'garmin' }]); s.close();
});
test('sharing Garmin data is agreed per company, and never with one that may train on it', async () => {
  await call('wipe', { sure: true }); await change({ op: 'finish_setup' });
  store.setNight('garmin', '2027-01-19', { sleep: 3.3, hrv: 'low', ms: 41 });
  for (const p of PROVIDERS) store.setSecret(p.secret, 'k');
  aiAnswer = { reply: 'You slept 3.3 hours.', changes: [] };
  const sent = () => JSON.stringify(aiSaw.messages);
  await call('ai', { provider: 'groq' }); await call('sources/garmin/ai', { on: true });
  await call('chat', { text: 'one' }); assert.equal(aiSaw.provider.id, 'groq'); assert.equal(aiSaw.key, 'k'); assert.ok(sent().includes('3.3'));
  for (const id of ['gemini', 'openrouter', 'mistral']) {
    const s = await call('ai', { provider: id }); assert.equal(s.sources[0].sharing, false); assert.equal((await call('sources/garmin/ai', { on: true })).status, 400);
    store.setDoc('sharing', { on: ['garmin'], ever: ['garmin'], who: provider(id).who, from: 0 }); // even if the setting were forced on
    await call('chat', { text: 'two' }); assert.equal(aiSaw.provider.id, id); assert.ok(!sent().includes('3.3'), id); assert.ok(!sent().includes('one'), id);
  }
  assert.equal((await call('ai', { provider: 'claude-haiku' })).sources[0].sharing, false); await call('sources/garmin/ai', { on: true });
  assert.equal((await call('ai', { provider: 'claude-opus' })).sources[0].sharing, true); // same company, same agreement
  await call('chat', { text: 'three' }); assert.ok(sent().includes('3.3'));
  store.setDoc('ai', { provider: 'openai' }); // changed behind the settings page's back
  await call('chat', { text: 'four' }); assert.ok(!sent().includes('3.3') && !sent().includes('three'));
  assert.equal((await call('ai', { provider: 'constructor' })).status, 400);
  await call('wipe', { sure: true });
});
test('every AI service: request, answer, second try and errors', async () => {
  const seen = []; let plan = [];
  const good = JSON.stringify({ reply: ' Rest. ', changes: [{ op: 'checkin', legs: 'heavy', sleep: '5', hrv: 'none', type: 'none' }, { op: 'finish_setup' }, { op: 'set_session', date: '2027-01-20', kind: 'nonsense', minutes: null }, 7] });
  const ok = content => [200, { choices: [{ finish_reason: 'stop', message: { content } }] }];
  const stub = http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => { seen.push({ url: q.url, auth: q.headers.authorization, body: b && JSON.parse(b) }); const [s, j] = plan.shift(); r.writeHead(s, { 'content-type': 'application/json' }); r.end(typeof j === 'string' ? j : JSON.stringify(j)); }); });
  await new Promise(done => stub.listen(0, '127.0.0.1', done)); stub.unref();
  const others = PROVIDERS.filter(p => !p.claude), messages = [{ role: 'user', content: [{ type: 'text', text: 'data' }, { type: 'text', text: 'hi' }] }];
  for (const p of others) process.env[`RIDE_PLANNER_${p.id.toUpperCase()}_URL`] = `http://127.0.0.1:${stub.address().port}/v1`;
  const log = console.error; console.error = () => {};
  for (const p of others) {
    const go = () => ask({ provider: p, key: 'sk', messages });
    plan = [ok('```json\n' + good + '\n```')]; const a = await go(), q = seen.at(-1);
    assert.deepEqual(a, { reply: 'Rest.', changes: [{ op: 'checkin', legs: 'heavy', sleep: 5 }, { op: 'set_session', date: '2027-01-20' }] });
    assert.equal(q.url, '/v1/chat/completions'); assert.equal(q.auth, 'Bearer sk'); assert.equal(q.body.model, p.model); assert.equal(q.body.messages.at(-1).content, 'data\n\nhi');
    const s = q.body.response_format.json_schema.schema, item = s.properties.changes.items; assert.equal(item.additionalProperties, false); assert.deepEqual([...item.required].sort(), Object.keys(item.properties).sort()); assert.ok(!JSON.stringify(s).includes('""'));
    plan = [[400, { error: { message: 'schema not supported' } }], ok(good)]; assert.equal((await go()).reply, 'Rest.'); assert.equal(seen.at(-1).body.response_format.type, 'json_object');
    for (const [answer, want] of [[[401, {}], /didn’t accept/], [[400, { error: 'API key not valid' }], /didn’t accept/], [[429, {}], /limit for now/], [[429, { error: { code: 'insufficient_quota' } }], /out of credit/], [[402, {}], /out of credit/], [[404, {}], /Pick another AI/], [[413, {}], /too much/], [[500, {}], /error \(500\)/], [[200, { error: { code: 429 } }], /limit for now/], [[200, '<html>'], /couldn’t be read/], [ok('sorry'), /couldn’t be read/], [ok('{"changes":[]}'), /couldn’t be read/], [[200, { choices: [{ finish_reason: 'length', message: { content: good } }] }], /cut short/], [[200, { choices: [{ finish_reason: 'content_filter', message: {} }] }], /declined/]]) { plan = [answer]; await assert.rejects(go(), want, p.id); }
    await assert.rejects(ask({ provider: p, key: '', messages }), /Add your/);
    plan = [[p.id === 'gemini' ? 400 : 401, 'API key not valid']]; assert.equal((await call('ai', { provider: p.id, key: 'bad' })).status, 401); assert.ok(!store.secrets()[p.secret]); // a refused key is not kept
    plan = [[200, { data: [] }]]; const set = await call('ai', { provider: p.id, key: ' fine ' }); assert.equal(set.ai.provider, p.id); assert.ok(set.ai.ready); assert.equal(store.secrets()[p.secret], 'fine'); assert.ok(!JSON.stringify(set).includes('fine'));
    assert.equal((await call('ai', { provider: p.id, key: '' })).ai.ready, false);
  }
  console.error = log; for (const p of others) delete process.env[`RIDE_PLANNER_${p.id.toUpperCase()}_URL`]; stub.close(); stub.closeAllConnections();
  assert.throws(() => readAnswer('null'), /couldn’t be read/);
});

// ---- Connected services
const stubServer = async handler => { const seen = [], s = http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => { const url = new URL(q.url, 'http://x'); seen.push({ method: q.method, path: url.pathname, query: url.searchParams, headers: q.headers, body: b }); const a = handler(q.method, url, b, q) ?? [404, '']; r.writeHead(a[0], { 'content-type': 'application/json' }); r.end(typeof a[1] === 'string' ? a[1] : JSON.stringify(a[1])); }); }); await new Promise(ok => s.listen(0, '127.0.0.1', ok)); s.unref(); return { seen, url: `http://127.0.0.1:${s.address().port}`, close: () => { s.close(); s.closeAllConnections(); } }; };
const src = (s, id) => s.sources.find(x => x.id === id);
const signIn = async id => { const { url } = await call('sources/' + id, { client: 'cid', secret: 'shh' }), u = new URL(url); assert.match(u.searchParams.get('redirect_uri'), new RegExp(`^http://localhost:\\d+/connect/${id}$`)); assert.equal(u.searchParams.get('state').length, 8); return u.searchParams.get('state'); };
const settled = async id => { for (let i = 0; i < 100; i++) { const s = src(await call('settings'), id); if (!s.busy && (s.ok || s.error)) return s; await new Promise(ok => setTimeout(ok, 20)); } throw new Error('never settled'); };

test('intervals.icu: Strava and Garmin rides are refused, and only sessions sent from here are touched', async () => {
  await call('wipe', { sure: true }); await change({ op: 'profile', ftp: 250 }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  let ok = true;
  const ride = (id, source, day, more) => ({ id, source, start_date_local: `2027-01-${day}T10:00:00`, name: 'From ' + source, type: 'Ride', moving_time: 3600, distance: 30000, icu_weighted_avg_watts: 222, icu_training_load: 80, average_heartrate: 140, ...more });
  const stub = await stubServer((m, u) => !ok ? [401, {}] : u.pathname.endsWith('/activities') ? [200, [ride('i1', 'STRAVA', 10, { _note: 'STRAVA activities are not available via the API' }), ride('i2', 'GARMIN_CONNECT', 11), ride('i3', undefined, 12), ride('i4', 'WAHOO', 13), ride('i5', 'UPLOAD', 14), ride('i6', 'STRAVA', 15)]] : [200, {}]);
  process.env.RIDE_PLANNER_INTERVALS_URL = stub.url;
  ok = false; assert.equal((await call('sources/intervals', { key: 'bad' })).status, 401); assert.equal(store.secrets().intervals, undefined);
  ok = true; assert.ok(src(await call('sources/intervals', { key: ' good ' }), 'intervals').on);
  assert.equal(stub.seen.at(-1).headers.authorization, 'Basic ' + Buffer.from('API_KEY:good').toString('base64'));
  let s = src(await call('sources/intervals/sync', {}), 'intervals'); assert.deepEqual([s.rides, s.left], [2, 4]);
  assert.deepEqual((await call('rides')).rides.map(r => r.name), ['From UPLOAD', 'From WAHOO']);
  // Wahoo rides shape the plan but stay out of the chat, even with sharing on.
  aiAnswer = { reply: 'ok', changes: [] }; await call('chat', { text: 'one' }); assert.ok(!JSON.stringify(aiSaw.messages).includes('From UPLOAD'));
  await call('ai', { provider: 'groq' }); await call('sources/intervals/ai', { on: true }); await call('chat', { text: 'two' });
  const sent = JSON.stringify(aiSaw.messages); assert.ok(sent.includes('From UPLOAD') && !sent.includes('WAHOO') && !sent.includes('STRAVA'));
  assert.deepEqual((await call('rides')).rides.map(r => r.hidden), [false, true]);
  // Sending the plan.
  stub.seen.length = 0; const out = await call('send', {}), post = stub.seen.find(x => x.method === 'POST'), gone = stub.seen.find(x => x.method === 'PUT');
  assert.equal(post.path, '/athlete/0/events/bulk'); assert.equal(post.query.get('upsert'), 'true');
  const events = JSON.parse(post.body); assert.equal(out.sent.count, events.length); assert.ok(events.length > 4);
  for (const e of events) { assert.match(e.external_id, /^ride-planner-2027-01-\d\d$/); assert.ok(e.start_date_local >= '2027-01-19'); assert.match(e.description, /^(- \d+m \d+-\d+%\n?)+$/); }
  assert.equal(gone.path, '/athlete/0/events/bulk-delete'); for (const e of JSON.parse(gone.body)) assert.match(e.external_id, /^ride-planner-/);
  assert.equal(events.length + JSON.parse(gone.body).length, 13); // Tuesday to the end of next week
  // A ride the rider removes stays removed.
  const id = (await call('rides')).rides[0].id; await call('rides/' + id, undefined, 'DELETE'); await call('sources/intervals/sync', {}); assert.equal((await call('rides')).rides.length, 1);
  await call('sources/intervals', undefined, 'DELETE'); assert.equal((await call('rides')).rides.length, 0); assert.equal(store.messages().length, 0);
  delete process.env.RIDE_PLANNER_INTERVALS_URL; stub.close();
});
test('Polar: sign-in, rides, sleep and HRV', async () => {
  await call('wipe', { sure: true }); await change({ op: 'finish_setup' });
  const stub = await stubServer((m, u, b) => ({
    '/token': [200, { access_token: 'tok-secret', x_user_id: 77 }], '/v3/users': [409, ''], '/v3/users/77': [204, ''],
    '/v3/exercises': [200, [{ id: 'p1', start_time: '2027-01-18T10:40:02', duration: 'PT2H44M10S', distance: 60500, sport: 'CYCLING', detailed_sport_info: 'ROAD_BIKING', heart_rate: { average: 129 } }, { id: 'p2', start_time: '2027-01-17T10:40:02', duration: 'PT30M', sport: 'RUNNING' }]],
    '/v3/users/sleep': [200, { nights: [{ date: '2027-01-19', light_sleep: 14400, deep_sleep: 3600, rem_sleep: 5400, unrecognized_sleep_stage: 0 }] }],
    '/v3/users/nightly-recharge': [200, { recharges: [{ date: '2027-01-19', heart_rate_variability_avg: 48 }] }],
  })[u.pathname]);
  process.env.RIDE_PLANNER_POLAR_URL = stub.url;
  const go = q => fetch(base + '/connect/polar?' + q, { redirect: 'manual' }), state = await signIn('polar');
  assert.match((await go('state=wrong&code=c')).headers.get('location'), /failed=polar/); assert.equal(store.secrets().polar, undefined);
  assert.match((await go(`state=${state}&code=c`)).headers.get('location'), /connected=polar/);
  assert.match((await go(`state=${state}&code=c`)).headers.get('location'), /failed=polar/); // a state works once
  const t = stub.seen.find(x => x.path === '/token'); assert.equal(t.headers.authorization, 'Basic ' + Buffer.from('cid:shh').toString('base64')); assert.match(t.body, /grant_type=authorization_code&code=c&redirect_uri=/);
  for (let i = 0; i < 50 && !store.hasData('polar'); i++) await new Promise(ok => setTimeout(ok, 20));
  const r = (await call('rides')).rides; assert.deepEqual([r[0].min, r[0].km, r[0].hr, r[0].bike, r[1].bike], [164, 60.5, 129, true, false]);
  const v = await call('view'); assert.deepEqual([v.check.sleep, v.check.from.sleep, v.check.hrv], [6.5, 'Polar', null]); // one night says nothing about usual HRV
  assert.ok(!(await (await fetch(base + '/api/settings')).text()).includes('secret'));
  const off = await call('sources/polar', undefined, 'DELETE'); assert.equal(src(off, 'polar').stored, false); assert.equal(off.chatCleared, false); assert.ok(stub.seen.some(x => x.method === 'DELETE' && x.path === '/v3/users/77'));
  delete process.env.RIDE_PLANNER_POLAR_URL; stub.close();
});
test('WHOOP shapes the plan and never reaches an AI', async () => {
  await call('wipe', { sure: true }); await change({ op: 'profile', ftp: 250 }, { op: 'finish_setup' });
  const day = i => new Date(Date.UTC(2027, 0, 19 - i)).toISOString().slice(0, 10), h = 36e5;
  const nights = Array.from({ length: 30 }, (_, i) => ({ id: 's' + i, end: day(i) + 'T06:30:00.000Z', timezone_offset: '+00:00', nap: false, score_state: 'SCORED', score: { stage_summary: { total_light_sleep_time_milli: (i ? 4 : 1.3) * h, total_slow_wave_sleep_time_milli: h, total_rem_sleep_time_milli: h } } }));
  nights.push({ ...nights[0], id: 'nap', nap: true }, { ...nights[1], id: 'x', score_state: 'PENDING_SCORE' });
  const rec = nights.slice(0, 30).map((s, i) => ({ sleep_id: s.id, score_state: 'SCORED', score: { hrv_rmssd_milli: i ? 60 + i % 5 : 31.7 } })), page = (l, u) => { const a = +(u.searchParams.get('nextToken') ?? 0); return [200, { records: l.slice(a, a + 25), next_token: a + 25 < l.length ? String(a + 25) : null }]; };
  let n = 0;
  const stub = await stubServer((m, u) => u.pathname === '/oauth/oauth2/token' ? [200, { access_token: 'a' + ++n, refresh_token: 'r' + n, expires_in: n === 1 ? 1 : 3600 }] : u.pathname.endsWith('/activity/sleep') ? page(nights, u) : u.pathname.endsWith('/recovery') ? page(rec, u) : null);
  process.env.RIDE_PLANNER_WHOOP_URL = stub.url;
  await fetch(base + `/connect/whoop?state=${await signIn('whoop')}&code=c`, { redirect: 'manual' });
  const s = await settled('whoop'); assert.deepEqual([s.nights, s.error], [30, undefined]);
  assert.match(stub.seen.filter(x => x.path.endsWith('/token'))[1].body, /grant_type=refresh_token.*refresh_token=r1/); assert.equal(store.secrets().whoop.refresh, 'r2'); assert.equal(stub.seen.at(-1).headers.authorization, 'Bearer a2');
  let v = await call('view'); assert.deepEqual([v.check.sleep, v.check.hrv, v.check.from.hrv], [3.3, 'low', 'WHOOP']); assert.ok(v.check.score < 45); assert.deepEqual(v.withheld, ['WHOOP']);
  const t = await call('trends'); assert.equal(t.hrvFrom, 'WHOOP'); assert.ok(t.sleepFrom.includes('WHOOP'));
  await call('ai', { provider: 'groq' }); assert.equal((await call('sources/whoop/ai', { on: true })).status, 400);
  store.setDoc('sharing', { who: 'Groq', on: ['whoop'], ever: [], from: 0 }); // even if the setting were forced on
  aiAnswer = { reply: 'ok', changes: [] }; await call('chat', { text: 'how am I' });
  const data = JSON.parse(aiSaw.messages.at(-1).content[0].text.split('\n')[1]); assert.deepEqual([data.check_in.sleep_hours, data.check_in.hrv, data.recovery_out_of_100], [null, null, null]); assert.deepEqual(data.connected_but_not_shared_with_you, ['WHOOP']);
  assert.equal((await call('sources/nope', { key: 'x' })).status, 404); assert.equal((await call('sources/constructor/sync', {})).status, 404);
  await call('wipe', { sure: true }); delete process.env.RIDE_PLANNER_WHOOP_URL; stub.close();
});
test('Garmin wins when two services have the same night or ride', () => {
  const s = openStore(':memory:');
  s.setNight('whoop', '2027-01-19', { sleep: 6, ms: 50 }); s.setNight('garmin', '2027-01-19', { sleep: 7 });
  assert.deepEqual(s.night('2027-01-19'), { sleep: 7, hrv: null, sleepFrom: 'garmin', hrvFrom: 'whoop' }); assert.equal(s.night('2027-01-19', id => id !== 'garmin').sleep, 6);
  const at = { start: '2027-01-18T10:00', name: 'A', bike: true, min: 60 };
  s.addRide({ ...at, source: 'garmin', ext: '1', np: 200 }, { quiet: true }); s.addRide({ ...at, source: 'intervals', ext: '2', np: 999 }, { quiet: true }); assert.deepEqual([s.rides().length, s.rides()[0].np], [1, 200]);
  s.close();
});
test('version 0.2 data moves over, sharing choice included', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rp-')), file = path.join(dir, 'planner.db'), db = new DatabaseSync(file);
  db.exec(`CREATE TABLE docs (key TEXT PRIMARY KEY, json TEXT NOT NULL); CREATE TABLE wellness (date TEXT PRIMARY KEY, sleep REAL, hrv TEXT, ms REAL); INSERT INTO wellness VALUES ('2027-01-19', 7.2, 'low', 40); INSERT INTO docs VALUES ('garmin', '{"ok":5}'), ('garminAi', '{"on":true,"who":"Groq","from":3}'), ('secrets', '{"garmin":"k"}');`); db.close();
  const s = openStore(file); assert.deepEqual(s.night('2027-01-19'), { sleep: 7.2, hrv: 'low', sleepFrom: 'garmin', hrvFrom: 'garmin' }); assert.equal(s.getDoc('sync:garmin').ok, 5); assert.deepEqual(s.getDoc('sharing'), { who: 'Groq', on: ['garmin'], ever: ['garmin'], from: 3 }); assert.equal(s.secrets().garmin, 'k');
  s.close(); openStore(file).close(); rmSync(dir, { recursive: true });
});
const tcx = `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="Biking"><Id>2027-01-17T09:00:00Z</Id><Lap StartTime="2027-01-17T09:00:00Z"><TotalTimeSeconds>1500</TotalTimeSeconds><DistanceMeters>12500</DistanceMeters><Track>${Array.from({ length: 300 }, (_, i) => `<Trackpoint><Time>${new Date(Date.UTC(2027, 0, 17, 9, 0, i * 5)).toISOString()}</Time><DistanceMeters>${i * 41}</DistanceMeters><HeartRateBpm><Value>140</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:Watts>210</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`).join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
const gpx = (creator, time = true) => `<?xml version="1.0"?><gpx creator="${creator}" xmlns="x"><trk><name>Moor &amp; back</name><type>cycling</type><trkseg>${Array.from({ length: 121 }, (_, i) => `<trkpt lat="${54 + i * .001}" lon="-1.5"><ele>9</ele>${time ? `<time>${new Date(Date.UTC(2027, 0, 16, 9, 0, i * 10 + (i > 60 ? 900 : 0))).toISOString()}</time>` : ''}</trkpt>`).join('')}</trkseg></trk></gpx>`;
test('.tcx and .gpx rides, and nothing made by Strava', async () => {
  let r = await readRideFile(Buffer.from(tcx), 'a.tcx'); assert.deepEqual([r.min, r.km, r.np, r.hr, r.best20, r.bike], [25, 12.5, 210, 140, 210, true]);
  r = await readRideFile(Buffer.from(gzipSync(Buffer.from(gpx('Karoo')))), 'a.gpx.gz'); assert.deepEqual([r.name, r.min, r.bike, r.np], ['Moor & back', 20, true, null]); assert.ok(Math.abs(r.km - 13.3) < .1); // the 15 minute stop isn't riding
  await assert.rejects(readRideFile(Buffer.from(gpx('StravaGPX')), 'a.gpx'), /Strava/); await assert.rejects(readRideFile(Buffer.from(gpx('x', false)), 'a.gpx'), /route/); await assert.rejects(readRideFile(Buffer.from('<html>'), 'a.gpx'), /readable/);
  assert.throws(() => rideFromFit({ file_ids: [{ manufacturer: 'strava' }], sessions: [{ start_time: '2027-01-17T09:00:00Z', total_timer_time: 5400 }] }), /Strava/);
});
test('a ride folder is read once, and only finished files', async () => {
  await call('wipe', { sure: true });
  const dir = mkdtempSync(path.join(tmpdir(), 'rides-')), old = new Date(Date.now() - 36e5), put = (n, t, when = old) => { writeFileSync(path.join(dir, n), t); utimesSync(path.join(dir, n), when, when); };
  put('a.tcx', tcx); put('b.gpx', gpx('StravaGPX')); put('c.gpx', gpx('Karoo'), new Date()); put('notes.txt', 'x'); put('inProgressActivity.fit', 'x');
  assert.equal((await call('folders', { path: 'rides' })).status, 400); assert.equal((await call('folders', { path: dir + '-no' })).status, 400);
  let s = await call('folders', { path: `"${dir}"` }); assert.deepEqual([s.folders[0].rides, s.folders[0].bad], [1, 1]); assert.equal((await call('folders', { path: dir })).status, 400);
  utimesSync(path.join(dir, 'c.gpx'), old, old); s = await call('folders/scan', {}); assert.equal(s.folders[0].rides, 2);
  await call('rides/' + (await call('rides')).rides[0].id, undefined, 'DELETE'); s = await call('folders/scan', {}); assert.equal((await call('rides')).rides.length, 1);
  rmSync(dir, { recursive: true }); s = await call('folders/scan', {}); assert.match(s.folders[0].error, /gone/); assert.equal((await call('folders', { path: dir }, 'DELETE')).folders.length, 0);
});
test('calendar links people copy by mistake', async () => {
  const s = await call('feeds', { name: 'x', url: 'https://calendar.google.com/calendar/u/0?cid=abc' }); assert.equal(s.status, 400); assert.match(s.error, /Secret address/);
});

test('the desktop app keeps what earlier versions saved, won’t share its port and ends sign-ins in the browser', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ride-planner-')), was = process.env.RIDE_PLANNER_DATA;
  process.env.RIDE_PLANNER_DATA = dir;
  try {
    const old = openStore(path.join(dir, 'planner.db')), state = freshState();
    state.setup = true; state.profile.ftp = 243; old.setDoc('state', state); old.close();
    const run = await start({ port: 0, background: false, desktop: true, weather: async () => ({}) }), at = `http://127.0.0.1:${run.port}`;
    assert.equal((await (await fetch(at + '/api/view')).json()).profile.ftp, 243);
    assert.equal((await fetch(at + '/connect/polar?error=access_denied', { redirect: 'manual' })).headers.get('location'), '/signed-in.html');
    assert.equal((await fetch(at + '/signed-in.html')).status, 200);
    for (const page of ['/', '/signed-in.html', '/manifest.webmanifest']) { const text = await (await fetch(at + page)).text(); assert.ok(text.includes(NAME), page); assert.ok(!text.includes('%NAME%'), page); }
    for (const font of ['newsreader/opsz.css', 'figtree/index.css', 'newsreader/LICENSE', 'figtree/LICENSE']) assert.equal((await fetch(`${at}/fonts/${font}`)).status, 200, font);
    await assert.rejects(start({ port: run.port, background: false }), { code: 'EADDRINUSE' });
    run.stop();
    const again = await start({ port: run.port, background: false }); again.stop(); // the data and the port are free straight away
  } finally { if (was === undefined) delete process.env.RIDE_PLANNER_DATA; else process.env.RIDE_PLANNER_DATA = was; rmSync(dir, { recursive: true, force: true }); }
});
test('deleting everything leaves nothing readable, and the export has the nights and calendars', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ride-planner-')), file = path.join(dir, 'planner.db'), s = openStore(file);
  s.addRide({ source: 'typed', start: '2027-01-18T10:00', name: 'Findable ride name', min: 60 }); s.addFeed({ name: 'Uni', url: 'https://example.com/secret-link', ics: ICS }); s.setNight('garmin', '2027-01-19', { sleep: 7 });
  const run = createApp(s, { background: false }).listen(0, '127.0.0.1'); await new Promise(ok => run.on('listening', ok));
  const out = await (await fetch(`http://127.0.0.1:${run.address().port}/api/export`)).text(), got = JSON.parse(out);
  assert.equal(got.nights.length, 1); assert.equal(got.calendars[0].name, 'Uni'); assert.ok(!out.includes('secret-link'));
  s.wipe();
  for (const f of [file, file + '-wal']) assert.ok(!existsSync(f) || !/Findable|secret-link/.test(readFileSync(f, 'latin1')), f);
  run.close(); run.closeAllConnections(); s.close(); rmSync(dir, { recursive: true, force: true });
});

test('the longest recent ride counts bike rides from the last 30 days, and only those it may use', () => {
  const s = openStore(':memory:'), add = (date, min, more) => s.addRide({ source: 'file', ext: date + min, start: `${date}T09:00`, name: 'Ride', sport: 'cycling', bike: true, min, ...more });
  const longest = opts => buildWeek(s, s.state(), '2027-01-18', { now, ...opts }).week.longest;
  assert.equal(longest(), null);
  add('2026-12-01', 300); assert.equal(longest(), null);
  add('2027-01-10', 100); add('2027-01-12', 200, { bike: false, sport: 'running' }); assert.equal(longest(), 100);
  add('2027-01-14', 150, { source: 'garmin' }); assert.equal(longest(), 150); assert.equal(longest({ may: source => source !== 'garmin' }), 100);
  s.close();
});
test('the Science page has its entries', async () => {
  const r = await call('science'); assert.ok(r.topics.length > 10 && r.levels.ours && r.checked);
});

test('how a session went: asked once, kept from the AI, and in the download', async () => {
  const s = openStore(':memory:'); let time = new Date(2027, 0, 19, 7, 30), saw;
  const srv = await new Promise(ok => { const x = createApp(s, { clock: () => time, weather: async () => null, background: false, ask: async o => { saw = o; return { reply: 'Fine.', changes: [] }; } }).listen(0, '127.0.0.1', () => ok(x)); });
  srv.unref();
  const go = async (path, body, method = body ? 'POST' : 'GET') => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/${path}`, { method, headers: { 'x-ride-planner': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  await go('change', { changes: [{ op: 'profile', ftp: 250 }, { op: 'add_goal', type: 'hours', target: 7 }, { op: 'finish_setup' }, { op: 'set_session', date: '2027-01-19', kind: 'threshold', minutes: 65, start: '17:00' }] });
  let v = await go('view'); assert.equal(v.question, null); // not before the session
  v = await go('change', { changes: [{ op: 'set_session', date: '2027-01-19', kind: 'recovery', minutes: 40, start: '17:00' }] });
  const kept = s.getDoc('planned')['2027-01-19']; assert.deepEqual([kept.kind, kept.min, kept.start, kept.first.kind], ['recovery', 40, 1020, 'threshold']);
  time = new Date(2027, 0, 19, 18, 0); v = await go('view'); assert.deepEqual(v.question, { date: '2027-01-19', ago: 0, kind: 'recovery', name: 'Recovery spin', min: 40, did: null });
  assert.equal((await go('sessions/2027-01-19', { felt: 'hard' })).status, 400); assert.equal((await go('sessions/2027-01-01', { did: 'done' })).status, 404); assert.equal((await go('sessions/nope', { did: 'done' })).status, 400);
  v = await go('sessions/2027-01-19', { did: 'missed' }); assert.equal(v.question.did, 'missed'); assert.equal((await go('sessions/2027-01-19', { felt: 'hard' })).status, 400);
  v = await go('sessions/2027-01-19', { did: null }); assert.equal(v.question.did, null);
  await go('sessions/2027-01-19', { did: 'done' }); v = await go('sessions/2027-01-19', { felt: 'hard' });
  assert.equal(v.question, null); assert.deepEqual(v.days[1].answer, { did: 'done', felt: 'hard', why: null, open: true });
  await go('chat', { text: 'hello' }); assert.ok(!/answer|"felt":"hard"|question/.test(JSON.stringify(saw.messages)));
  const file = await go('export'); assert.equal(file.answers['2027-01-19'].felt, 'hard'); assert.equal(file.answers['2027-01-19'].plan.first.kind, 'threshold'); assert.ok(file.planned['2027-01-19']);
  // Another device brings the file in, keeps its own answers and ignores nonsense.
  const other = openStore(':memory:'); other.setDoc('answers', { '2027-01-18': { did: 'done' } });
  bringIn(other, { answers: { ...file.answers, '2027-01-18': { did: 'missed' }, x: { did: 'done' }, '2027-01-17': { did: 'evil' } }, planned: { '2027-01-16': { kind: 'toString', min: 9 } } });
  assert.deepEqual([Object.keys(other.getDoc('answers')).sort(), other.getDoc('answers')['2027-01-18'].did, other.getDoc('planned')], [['2027-01-18', '2027-01-19'], 'done', {}]); other.close();
  // Disconnecting a service forgets plans built on its data, not what the rider said.
  s.setDoc('answers', { '2027-01-01': { did: 'done', felt: 'right', plan: { kind: 'long', min: 90, first: { from: [{ source: 'garmin' }] } } }, '2027-01-02': { closed: true, plan: { from: [{ source: 'garmin' }] } }, '2027-01-03': { did: 'missed', plan: { from: [{ source: 'polar' }] } } });
  dropPlans(s, 'garmin'); assert.deepEqual(s.getDoc('answers'), { '2027-01-01': { did: 'done', felt: 'right' }, '2027-01-03': { did: 'missed', plan: { from: [{ source: 'polar' }] } } });
  // WHOOP plans go after their 60 days from both places, and a phone that can't connect it never takes them in.
  const w = { kind: 'long', min: 90, from: [{ source: 'whoop' }] }, set = x => { x.setDoc('planned', { '2026-10-01': w, '2027-01-18': w }); x.setDoc('answers', { '2026-10-01': { did: 'done', plan: w } }); };
  set(s); dropPlans(s, 'whoop', '2026-11-20'); assert.deepEqual([Object.keys(s.getDoc('planned')), s.getDoc('answers')['2026-10-01']], [['2027-01-18'], { did: 'done' }]);
  const phone = openStore(':memory:'); bringIn(phone, { planned: { '2027-01-18': w }, answers: { '2027-01-18': { did: 'done', plan: w } } }, ['whoop']); assert.deepEqual([phone.getDoc('planned'), phone.getDoc('answers')], [{}, { '2027-01-18': { did: 'done' } }]); phone.close();
  s.setDoc('planned', { '2027-01-19': kept });
  // A session is asked about for three days, then left alone.
  s.setDoc('answers', {}); time = new Date(2027, 0, 22, 6, 0); assert.equal((await go('view')).question.ago, 3); time = new Date(2027, 0, 23, 6, 0); s.setDoc('planned', { '2027-01-19': kept }); assert.equal((await go('view')).question, null);
  // A ride done on the guided screen answers for itself, and can still be changed.
  time = new Date(2027, 0, 19, 18, 0); await go('sessions/2027-01-19', { did: 'changed' }); v = await go('sessions/2027-01-19', { skip: true });
  assert.equal(v.question, null); assert.deepEqual(v.days[1].answer, { did: 'changed', felt: null, why: null, open: true });
  srv.closeAllConnections(); srv.close(); s.close();
});

const readBack = bytes => new Promise((ok, no) => new (FitModule.default ?? FitModule)({ mode: 'list' }).parse(bytes, (e, d) => e ? no(e) : ok(d)));
test('.fit workouts: a sound file with a step for each part, followed by watts, heart rate or feel', async () => {
  const day = p => ({ date: '2027-01-19', kind: 'threshold', steps: E.steps(p, 'threshold', 65) }), rows = b => { // the step rows, read straight from the bytes
    const out = []; let at = 14; const size = {};
    while (at < b.length - 2) { const h = b[at]; if (h & 0x40) { const n = b[at + 5]; size[h & 15] = Array.from({ length: n }, (_, i) => [b[at + 6 + i * 3], b[at + 7 + i * 3]]); at += 6 + n * 3; } else { const m = {}; at++; for (const [f, n] of size[h]) { m[f] = b.subarray(at, at + n); at += n; } if (h === 2) out.push(m); } }
    return out;
  };
  const crc = b => b.reduce((c, x) => { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? c >>> 1 ^ 0xa001 : c >>> 1; return c; }, 0), text = b => b.toString('latin1').replace(/\0/g, '');
  const watts = fitFor(day({ power: true, ftp: 240 }), 'power', now), r = rows(watts), d = day({}).steps;
  assert.equal(crc(watts), 0); assert.equal(watts.readUInt32LE(4), watts.length - 16); assert.equal(r.length, d.length); await readBack(watts);
  assert.equal(r.reduce((a, x) => a + x[2].readUInt32LE(), 0), 65 * 6e4);
  assert.deepEqual([r[1][3][0], r[1][5].readUInt32LE(), r[1][6].readUInt32LE()], [4, 1235, 1245]);
  assert.equal(rows(fitFor(day({ power: true }), 'power', now))[1][5].readUInt32LE(), 97); // no FTP here, so the device uses its own
  const hr = rows(fitFor(day({ maxHr: 190 }), 'hr', now))[1]; assert.deepEqual([hr[3][0], hr[5].readUInt32LE(), hr[6].readUInt32LE()], [1, 263, 277]);
  const feel = rows(fitFor(day({}), 'effort', now))[1]; assert.equal(feel[3][0], 2); assert.equal(text(feel[0]), 'Hard 8/10');
});
test('sessions go straight onto a plugged-in Garmin, and nothing else on it is touched', async () => {
  await call('wipe', { sure: true }); await change({ op: 'profile', maxHr: 190 }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  const root = mkdtempSync(path.join(tmpdir(), 'drive-')), other = mkdtempSync(path.join(tmpdir(), 'drive-')), G = path.join(root, 'Garmin');
  mkdirSync(path.join(other, 'Garmin')); process.env.RIDE_PLANNER_DRIVES = [other, path.join(root, 'none'), root].join(path.delimiter);
  try {
    assert.deepEqual(await find(), []); assert.equal((await call('device', {})).status, 404); // a folder with the name isn't enough
    for (const n of ['NewFiles', 'Workouts']) mkdirSync(path.join(G, n), { recursive: true });
    writeFileSync(path.join(G, 'GarminDevice.xml'), '<Device><Model><Description>Edge 530</Description></Model></Device>');
    writeFileSync(path.join(G, 'Workouts', 'Mine.fit'), 'x'); writeFileSync(path.join(G, 'Workouts', 'RidePlanner-20270112.fit'), 'x');
    assert.deepEqual((await call('device')).devices, ['Garmin Edge 530']);
    const r = await call('device', { by: 'hr' }), put = readdirSync(path.join(G, 'NewFiles'));
    assert.ok(r.count > 3); assert.equal(put.length, r.count); assert.ok(put.every(n => /^RidePlanner-2027\d{4}\.fit$/.test(n))); assert.deepEqual(readdirSync(path.join(G, 'Workouts')), ['Mine.fit']);
  } finally { delete process.env.RIDE_PLANNER_DRIVES; for (const d of [root, other]) rmSync(d, { recursive: true }); }
  const v = await call('view'), d = v.days.find(x => x.steps.length); assert.deepEqual(v.ways, ['hr', 'effort']);
  const f = await fetch(`${base}/api/workout/${d.date}?type=fit&by=power`); assert.match(f.headers.get('content-disposition'), /RidePlanner-\d{8}\.fit/); assert.equal(Buffer.from(await f.arrayBuffer()).toString('latin1', 8, 12), '.FIT');
  assert.match((await (await fetch(base + '/api/calendar')).text()).replace(/\r\n /g, ''), /DESCRIPTION:.*Warm up.*bpm/);
});
test('the guided session knows where it is', () => {
  const list = E.steps({}, 'vo2', 55), end = total(list); assert.equal(end, 3300);
  assert.deepEqual(at(list, 0), { i: 0, left: list[0].min * 60, through: 0, done: false }); assert.equal(at(list, startOf(list, 3)).i, 3); assert.equal(at(list, startOf(list, 3) - 1).i, 2); assert.equal(at(list, end).done, true);
  assert.deepEqual([clock(59.2), clock(600), clock(3661)], ['1:00', '10:00', '1:01:01']);
});

test('a guided ride only answers for its own day, and never over the rider', () => {
  const day = { date: '2027-01-19', min: 60 };
  assert.deepEqual([outcome(day, '2027-01-19', 60), outcome(day, '2027-01-19', 54), outcome(day, '2027-01-19', 30)], ['done', 'done', 'changed']);
  assert.deepEqual([outcome(day, '2027-01-18', 60), outcome({ ...day, answer: { did: 'missed' } }, '2027-01-19', 60)], [null, null]);
});

test('a ride saved from the guided session tells an AI nothing about a plan it may not see', () => {
  assert.deepEqual(guidedRide, { name: 'Guided ride' });
  const page = readFileSync(new URL('../public/session.js', import.meta.url), 'utf8'), body = /api\('rides', \{ body: \{([^;]*?)\} \}\)/.exec(page)[1];
  assert.doesNotMatch(body, /day\./); assert.doesNotMatch(/name="felt"[^>]*>/.exec(page)[0], /checked/);
});
