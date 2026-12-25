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
import { INCLUDED, PROVIDERS, provider } from '../server/providers.js';
import { HELP, dayIn, quick, spanIn } from '../server/quick.js';
import { eventsFor } from '../server/calendar.js';
import { readActivities, readHrv, readSleep } from '../server/garmin.js';
import { find } from '../server/device.js';
import { icsFor, zwoFor } from '../server/files.js';
import { fitFor } from '../server/fit.js';
import FitModule from 'fit-file-parser';
import { best20, estimateFtp, fitness, loadSummary, normalizedPower, rideFromFit, readFit, readRideFile, withLoad } from '../server/rides.js';
import { NAME } from '../server/name.js';
import { start } from '../server/start.js';
import { guidedRide } from '../public/session.js';
import { at, clock, startOf, total } from '../public/session-clock.js';
import { dataDir, freshState, openStore } from '../server/store.js';
import { markOrigins, stateFor } from '../server/sources.js';
import { readForecast } from '../server/weather.js';
import { buildWeek } from '../server/week.js';

process.env.LEGROOM_AI_URL = ''; // the real service is never used in tests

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

let base, server, store, aiAnswer, aiSaw; const shown = []; // folders the app would have opened
before(async () => {
  store = openStore(':memory:');
  const app = createApp(store, { clock: () => now, weather: async () => ({ '2027-01-21': { rain: true, ice: false } }), background: false, reveal: dir => shown.push(dir), ask: async o => { aiSaw = o; if (aiAnswer instanceof Error) throw aiAnswer; return aiAnswer; } });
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
  store.setSecret('groq', 'k'); // without a key the chat gives quick help instead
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
  const blank = { op: 'checkin', id: '', type: '', name: '', target: 0, date: '', start: '', end: '', title: '', kind: '', minutes: 0, flag: '', sleep: 0, hrv: '', legs: '', ftp: 0, power: '', trainer: '', travel: 0, cycle_there: '' };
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
test('the simple settings: town, travel, indoors, and what the AI gets of them', async () => {
  store.setSecret('groq', 'k'); // without a key the chat gives quick help instead
  const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n' + [['a', 'Seminar', 'Secret Street 1'], ['b', 'Online class', 'https://teams.example/x']].map(([u, t, l]) => `BEGIN:VEVENT\r\nUID:${u}\r\nSUMMARY:${t}\r\nLOCATION:${l}\r\nDTSTART:20270127T${u === 'a' ? '10' : '15'}0000Z\r\nDTEND:20270127T${u === 'a' ? '11' : '16'}0000Z\r\nEND:VEVENT\r\n`).join('') + 'END:VCALENDAR';
  const s = await call('feeds', { name: 'Places', ics }), week = '2027-01-25', set = (...changes) => call('change', { week, changes });
  let v = await set({ op: 'profile', lat: 53.8, lon: -1.55, place: 'Leeds', travel: 20, cycleIn: true, trainer: true, indoorMax: 90, wet: 'any', dark: true });
  const day = v.days[2], ev = n => day.events.find(e => e.title === n);
  assert.deepEqual([ev('Seminar').away, ev('Online class').away], [true, false]); assert.equal(day.trips.length, 2); assert.equal(day.commute, 40); assert.ok(v.around.travel);
  assert.ok(!JSON.stringify(v).includes('Secret Street'), 'the place itself doesn’t reach the page');
  v = await set({ op: 'mark_away', id: ev('Seminar').id, away: false }); assert.equal(v.days[2].trips, undefined);
  aiAnswer = { reply: 'Noted.', changes: [{ op: 'profile', travel: 35 }] }; await call('chat', { text: 'My commute is 35 minutes' });
  const sent = JSON.stringify(aiSaw.messages); assert.ok(sent.includes('travel_minutes_each_way') && !sent.includes('Leeds') && !sent.includes('Secret Street') && !/"away"/.test(sent));
  v = await set({ op: 'profile', weekdayMax: '45' }); assert.equal(v.profile.weekdayMax, 45); assert.ok(v.days.slice(0, 5).every(d => d.min <= 45) && v.around.weekday && 'priorities' in v);
  v = await set({ op: 'profile', weekdayMax: 50 }); assert.equal(v.profile.weekdayMax, 45, 'only the lengths on offer'); v = await set({ op: 'profile', weekdayMax: 0 }); assert.equal(v.profile.weekdayMax, null);
  v = await set({ op: 'profile', lat: null, travel: null, indoorMax: 9999, wet: 'soup' }); assert.deepEqual([v.profile.lat, v.profile.place, v.profile.travel, v.profile.indoorMax, v.profile.wet], [null, '', null, 300, 'any']);
  await call('feeds/' + s.feeds.at(-1).id, undefined, 'DELETE'); await call('chat', undefined, 'DELETE');
});
test('travel an AI worked out from a service is hidden again when sharing stops', () => {
  const old = freshState(), garmin = [{ source: 'garmin' }], x = { today: '2027-01-19', calendar: [] };
  const next = markOrigins(old, applyChanges(old, [{ op: 'profile', travel: 22, cycleIn: true, trainer: true }], x).state, { ai: garmin });
  const off = stateFor(next, id => id !== 'garmin').profile; assert.deepEqual([off.travel, off.cycleIn, off.trainer, off.from], [null, false, false, undefined]);
  assert.equal(stateFor(next, () => true).profile.travel, 22);
  const own = applyChanges(next, [{ op: 'profile', travel: 25 }], x).state; assert.equal(stateFor(own, () => false).profile.travel, 25, 'a number the rider typed is their own');
});
test('the forecast by the hour covers the hour that follows, for the first days only', () => {
  const time = Array.from({ length: 24 * 8 }, (_, i) => new Date(Date.UTC(2027, 0, 20, i)).toISOString().slice(0, 16)), days = [...new Set(time.map(t => t.slice(0, 10)))];
  const f = readForecast({ daily: { time: days, precipitation_sum: days.map(() => 0) }, hourly: { time, precipitation: time.map((_, i) => i === 15 ? 2 : 0), temperature_2m: time.map((_, i) => i), wind_gusts_10m: time.map(() => 10), weather_code: time.map(() => 3) } });
  assert.equal(f['2027-01-20'].hours[14].mm, 2); assert.equal(f['2027-01-20'].hours[14].temp, 14); assert.ok(f['2027-01-25'].hours); assert.equal(f['2027-01-26'].hours, undefined);
});

test('Garmin data reaches the AI only while sharing is on', async () => {
  await call('wipe', { sure: true }); store.setSecret('groq', 'k');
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
  assert.match(zwoFor({ ...d, target: 'a < b & "c"' }), /a &lt; b &amp; &quot;c&quot;/); assert.match(icsFor([], now), /END:VCALENDAR/); assert.match(icsFor([{ date: '2027-01-19', strength: { start: 420, min: 30 } }], now).replace(/\r\n /g, ''), /SUMMARY:Strength\r\nDESCRIPTION:Two or three leg exercises/);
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
  await call('wipe', { sure: true }); store.setSecret('groq', 'k'); await change({ op: 'profile', ftp: 250 }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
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
  await call('wipe', { sure: true }); store.setSecret('groq', 'k'); await change({ op: 'profile', ftp: 250 }, { op: 'finish_setup' });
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

test('a new name still installs over the copies already out there', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')); // changing any of these leaves an installed app without updates, or without its data
  assert.deepEqual([pkg.name, pkg.build.appId, pkg.build.publish.owner, pkg.build.publish.repo], ['ride-planner', 'app.rideplanner.desktop', 'jonny2008', 'ride-planner']);
  if (!process.env.RIDE_PLANNER_DATA) assert.match(path.basename(dataDir()), /^\.?ride-planner$/);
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
    for (const page of ['/', '/signed-in.html', '/manifest.webmanifest']) { const text = await (await fetch(at + page)).text(); assert.ok(text.includes(NAME), page); assert.ok(!/%(NAME|LOGO)%/.test(text), page); }
    assert.match(await (await fetch(at + '/')).text(), /<strong>Leg<\/strong>Room/);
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
    writeFileSync(path.join(G, 'Workouts', 'Mine.fit'), 'x'); for (const n of ['RidePlanner-20270112.fit', 'Legroom-20270113.fit']) writeFileSync(path.join(G, 'Workouts', n), 'x');
    assert.deepEqual((await call('device')).devices, ['Garmin Edge 530']);
    const r = await call('device', { by: 'hr' }), put = readdirSync(path.join(G, 'NewFiles'));
    assert.ok(r.count > 3); assert.equal(put.length, r.count); assert.ok(put.every(n => /^LegRoom-2027\d{4}\.fit$/.test(n))); assert.deepEqual(readdirSync(path.join(G, 'Workouts')), ['Mine.fit']);
  } finally { delete process.env.RIDE_PLANNER_DRIVES; for (const d of [root, other]) rmSync(d, { recursive: true }); }
  const v = await call('view'), d = v.days.find(x => x.steps.length); assert.deepEqual(v.ways, ['hr', 'effort']);
  const f = await fetch(`${base}/api/workout/${d.date}?type=fit&by=power`); assert.match(f.headers.get('content-disposition'), /LegRoom-\d{8}\.fit/); assert.equal(Buffer.from(await f.arrayBuffer()).toString('latin1', 8, 12), '.FIT');
  assert.match((await (await fetch(base + '/api/calendar')).text()).replace(/\r\n /g, ''), /DESCRIPTION:.*Warm up.*bpm/);
});
test('the guided session knows where it is', () => {
  const list = E.steps({}, 'vo2', 55), end = total(list); assert.equal(end, 3300);
  assert.deepEqual(at(list, 0), { i: 0, left: list[0].min * 60, through: 0, done: false }); assert.equal(at(list, startOf(list, 3)).i, 3); assert.equal(at(list, startOf(list, 3) - 1).i, 2); assert.equal(at(list, end).done, true);
  assert.deepEqual([clock(59.2), clock(600), clock(3661)], ['1:00', '10:00', '1:01:01']);
});

test('a ride saved from the guided session tells an AI nothing about a plan it may not see', () => {
  assert.deepEqual(guidedRide, { name: 'Guided ride' });
  const page = readFileSync(new URL('../public/session.js', import.meta.url), 'utf8'), body = /api\('rides', \{ body: \{([^;]*?)\} \}\)/.exec(page)[1];
  assert.doesNotMatch(body, /day\./); assert.doesNotMatch(/name="felt"[^>]*>/.exec(page)[0], /checked/);
});

const alone = async (opts, f) => { // a fresh app of its own
  const s = openStore(':memory:'), app = createApp(s, { clock: () => now, weather: async () => null, background: false, ...opts }), srv = await new Promise(ok => { const x = app.listen(0, '127.0.0.1', () => ok(x)); }), at = `http://127.0.0.1:${srv.address().port}`;
  const ask = async (p, body, method = body === undefined ? 'GET' : 'POST') => { const r = await fetch(at + '/api/' + p, { method, headers: { 'x-ride-planner': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  try { await f({ s, at, ask, set: (...changes) => ask('change', { changes }) }); } finally { srv.close(); srv.closeAllConnections(); s.close(); }
};
test('times the rider is busy every week are kept free, and one week can be skipped', () => alone({}, async ({ ask, set }) => {
  let v = await set({ op: 'add_routine', title: 'Work', days: [0, 1, 2, 3, 4, 4, 9, 'x'], start: '09:00', end: '17:00' }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  assert.deepEqual(v.routine.map(r => r.days), [[0, 1, 2, 3, 4]]);
  assert.deepEqual(v.days.map(d => d.events.length), [1, 1, 1, 1, 1, 0, 0]);
  for (const d of v.days) if (d.start != null && d.events.length) assert.ok(d.start + d.min <= 510 || d.start >= 1050, d.date);
  const wed = v.days[2].events[0].id;
  v = await set({ op: 'mark_event', id: wed, draining: true }); assert.ok(v.days[2].events[0].draining && !v.days[3].events[0].draining);
  v = await set({ op: 'remove_event', id: wed }); assert.deepEqual([v.days[2].events.length, v.days[2].ignored, v.days[3].events.length], [0, 1, 1]);
  assert.equal((await ask('view?week=2027-01-25')).days[2].events.length, 1);
  v = await set({ op: 'restore_events', date: '2027-01-20' }); assert.equal(v.days[2].events.length, 1);
  v = await set({ op: 'remove_routine', id: v.routine[0].id }); assert.ok(!v.routine.length && v.days.every(d => !d.events.length));
  v = await set({ op: 'add_routine', title: 'x', days: [], start: '09:00', end: '17:00' }, { op: 'add_routine', title: 'x', days: [1], start: '17:00', end: '09:00' }); assert.equal(v.routine.length, 0);
}));
test('sessions sent out from here never come back as commitments', () => alone({}, async ({ ask, set, at, s }) => {
  const v = await set({ op: 'add_goal', type: 'hours', target: 6 }, { op: 'add_goal', type: 'strength', target: 2 }, { op: 'finish_setup' }), ics = await (await fetch(at + '/api/calendar')).text(), plan = x => x.days.map(d => [d.kind, d.min, d.start]);
  await ask('feeds', { name: 'Mine', ics }); let w = await ask('view'); assert.ok(w.days.every(d => !d.events.length)); assert.deepEqual(plan(w), plan(v));
  await ask('feeds', { name: 'Renamed', ics: ics.replace(/UID:.*/g, () => 'UID:' + Math.random()) }); w = await ask('view'); assert.ok(w.days.every(d => !d.events.length)); // some calendars give events a new id
  await ask('feeds', { name: 'Other', ics: ICS }); assert.ok((await ask('view')).days.some(d => d.events.length));
}));
test('the check-in asks about HRV only when the rider has it, and an answer can be taken back', () => alone({}, async ({ set, s }) => {
  let v = await set({ op: 'finish_setup' }); assert.equal(v.askHrv, false);
  v = await set({ op: 'profile', hrv: true }); assert.equal(v.askHrv, true);
  v = await set({ op: 'checkin', hrv: 'low', legs: 'ok' }); assert.equal(v.check.hrv, 'low');
  v = await set({ op: 'checkin', hrv: null }); assert.deepEqual([v.check.hrv, v.check.legs], [null, 'ok']);
  v = await set({ op: 'checkin', legs: null }); assert.equal(v.check.score, null); assert.deepEqual(s.state().checks, {});
  await set({ op: 'checkin', hrv: 'low' }); v = await set({ op: 'profile', hrv: false }); assert.deepEqual([v.askHrv, v.check.hrv], [false, null]);
}));
test('getting stronger is kept as a goal without a number, and a number can come later', () => alone({}, async ({ set }) => {
  let v = await set({ op: 'profile', level: 'new' }, { op: 'add_goal', type: 'ftp' }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  assert.deepEqual(v.goals.map(g => [g.type, g.target]), [['ftp', null], ['hours', 6]]); assert.deepEqual([v.profile.level, v.profile.levelFrom], ['new', '2027-01-19']);
  v = await set({ op: 'update_goal', id: v.goals[0].id, target: 210 }); assert.equal(v.goals[0].target, 210);
  v = await set({ op: 'add_goal', type: 'ftp' }, { op: 'profile', level: 'soup' }); assert.equal(v.goals[0].target, 210); assert.equal(v.profile.level, 'new');
}));
test('a tester’s copy offers no services that need a developer key, and the owner’s copy keeps them', async () => {
  await alone({ testers: true }, async ({ ask, at, s }) => {
    assert.deepEqual((await ask('settings')).sources, []); assert.equal((await ask('sources/garmin', { key: 'made-up' })).status, 404); assert.match(await (await fetch(at)).text(), /data-testers="yes"/);
    s.setSecret('garmin', 'made-up'); assert.deepEqual((await ask('settings')).sources.map(x => x.id), ['garmin']); // so it can still be disconnected
  });
  await alone({}, async ({ ask, at }) => { assert.equal((await ask('settings')).sources.length, 4); assert.match(await (await fetch(at)).text(), /data-testers="no"/); });
});
test('an event has its own start and length', () => alone({}, async ({ set }) => {
  let v = await set({ op: 'add_goal', type: 'event', name: 'Fondo', date: '2027-01-23', start: '07:30', minutes: 370 }, { op: 'finish_setup' }), d = v.days[5];
  assert.deepEqual([d.kind, d.start, d.min], ['event', 450, 375]);
  v = await set({ op: 'update_goal', id: v.goals[0].id, minutes: 90 }, { op: 'add_event', date: '2027-01-23', title: 'Lunch', start: '10:00', end: '11:00' }); d = v.days[5];
  assert.deepEqual([d.start, d.min], [450, 90]); assert.ok(!d.reasons.some(r => r[0] === 'Clash'));
  v = await set({ op: 'remove_goal', id: v.goals[0].id }, { op: 'add_goal', type: 'event', name: 'Plain', date: '2027-01-23' }); assert.deepEqual([v.days[5].start, v.days[5].min], [540, 240]);
}));
test('a data download can be put back on another computer, and anything else is refused', async () => {
  let file;
  await alone({}, async ({ s, ask, set }) => {
    await set({ op: 'profile', level: 'some' }, { op: 'add_routine', title: 'Work', days: [1], start: '09:00', end: '17:00' }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
    await ask('feeds', { name: 'Uni', ics: ICS }); await ask('rides', { date: '2027-01-17', time: '09:00', min: 60, effort: 'easy' }); s.setNight('garmin', '2027-01-18', { sleep: 7, hrv: 'low', ms: 40 }); s.setSecret('garmin', 'made-up'); file = await ask('export');
  });
  await alone({}, async ({ s, ask }) => {
    for (const bad of [{}, { plan: 3 }, { plan: { ...file.plan, goals: [null] } }, { plan: { ...file.plan, routine: 'x' } }]) assert.equal((await ask('restore', bad)).status, 400);
    assert.equal((await ask('view')).setup, false);
    assert.equal((await ask('restore', file)).added, 1); const v = await ask('view');
    assert.ok(v.setup && v.routine.length === 1 && v.profile.level === 'some' && v.days[1].events.length === 2); assert.deepEqual([s.nights().length, s.feeds().length, Object.keys(s.secrets()).length], [1, 1, 0]);
    assert.equal((await ask('restore', file)).added, 0); assert.equal(s.feeds().length, 1);
  });
});
test('a tester’s copy leaves out the AI that can’t be offered to others here', () => alone({ testers: true }, async ({ ask, s }) => {
  s.setDoc('ai', { provider: 'gemini' }); s.setSecret('gemini', 'made-up'); assert.notEqual((await ask('settings')).ai.provider, 'gemini'); // chosen earlier in the owner's copy
  assert.ok(!(await ask('settings')).ai.options.some(o => o.id === 'gemini')); assert.equal((await ask('ai', { provider: 'gemini', key: 'made-up' })).status, 400);
}));

const eventsIcs = list => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...list.flatMap(([uid, title, date, a, b]) => ['BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${title}`, `DTSTART:${date.replaceAll('-', '')}T${a}00`, `DTEND:${date.replaceAll('-', '')}T${b}00`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
test('a changed calendar moves only what it has to, says so until it is seen, and the plan then stays put', async () => {
  await call('wipe', { sure: true });
  await change({ op: 'profile', ftp: 240, power: true, earliest: '16:00', latest: '21:30' }, { op: 'add_goal', type: 'hours', target: 7 }, { op: 'finish_setup' });
  const id = store.addFeed({ name: 'Uni', ics: eventsIcs([['a', 'Lecture', '2027-01-20', '1000', '1200']]) });
  let v = await call('view'); assert.deepEqual(v.news, []);
  const hit = v.days.find(d => !d.today && !d.past && d.start != null), rest = d => [d.date, d.kind, d.min];
  store.refreshFeed(id, eventsIcs([['a', 'Lecture', '2027-01-20', '1000', '1200'], ['b', 'Lab outreach', hit.date, '1530', '2130']]));
  const after = await call('view'); assert.equal(after.news.length, 1);
  assert.match(after.news[0].events.join(), new RegExp(`^Lab outreach is new on ${hit.day}, 15:30 to 21:30$`)); assert.ok(after.news[0].moves.some(m => m.date === hit.date));
  assert.deepEqual(after.days.filter(d => d.date !== hit.date).map(rest).filter((x, i) => x + '' !== v.days.filter(d => d.date !== hit.date).map(rest)[i] + '').length <= 1, true);
  assert.equal((await call('view')).news.length, 1); // still there on a second look
  const ok = await call('news', {}); assert.deepEqual(ok.news, []); assert.deepEqual(ok.days.map(rest), after.days.map(rest));
  assert.deepEqual((await call('view')).days.map(rest), after.days.map(rest)); // and it doesn't jump back or reshuffle afterwards
  store.refreshFeed(id, eventsIcs([['a', 'Lecture', '2027-01-20', '1000', '1230'], ['b', 'Lab outreach', hit.date, '1530', '2130']]));
  assert.deepEqual((await call('view')).news, []); // a change that moves nothing isn't worth a word
  store.removeFeed(id);
});
test('what a disconnected service shaped isn’t kept in the week the plan stays close to', () => {
  const s = openStore(':memory:'); s.setDoc('calendar:seen', { x: 1 }); s.setDoc('sessions:sent', { x: 1 }); s.forget('garmin');
  assert.equal(s.getDoc('calendar:seen', null), null); assert.equal(s.getDoc('sessions:sent', null), null); s.close();
});
test('sessions for Wahoo, MyWhoosh and Zwift: the right files, ours replaced, others left alone, and a word when they are out of date', async () => {
  await call('wipe', { sure: true }); await change({ op: 'profile', ftp: 240, power: true }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  const box = mkdtempSync(path.join(tmpdir(), 'box-')), zwift = mkdtempSync(path.join(tmpdir(), 'zwift-')), Z = path.join(zwift, 'Workouts', '12345');
  mkdirSync(Z, { recursive: true }); writeFileSync(path.join(Z, 'Mine.zwo'), 'x'); writeFileSync(path.join(Z, 'LegRoom 2027-01-02 Threshold.zwo'), 'x');
  Object.assign(process.env, { RIDE_PLANNER_OUTBOX: box, RIDE_PLANNER_ZWIFT: zwift });
  try {
    assert.equal((await call('outbox', { to: '__proto__' })).status, 400);
    const files = {}; for (const to of ['wahoo', 'wahoo-older', 'mywhoosh']) { const r = await call('outbox', { to }); assert.ok(r.count > 3); files[to] = readdirSync(r.folder).map(n => [n, readFileSync(path.join(r.folder, n))]); assert.equal(files[to].length, r.count); }
    assert.equal(shown.length, 3);
    for (const [n, b] of files.wahoo) { assert.match(n, /^LegRoom-\d{8}\.fit$/); await readBack(b); }
    const [n, plan] = files['wahoo-older'][0], text = plan.toString(); assert.match(n, /^LegRoom-\d{8}\.plan$/); assert.match(text, /^=HEADER=\nNAME=[ -~]+\nDURATION=\d+\nPLAN_TYPE=0\nWORKOUT_TYPE=0\nLOCATION_TYPE=1\nSCHEDULED=2027\d{4}\nDESCRIPTION=[ -~]+\n\n=STREAM=\n/);
    for (const [, b] of files['wahoo-older']) { const t = b.toString(), secs = [...t.matchAll(/^MESG_DURATION_SEC>=(\d+)\?EXIT$/gm)].reduce((a, m) => a + +m[1], 0); assert.equal(secs, +/^DURATION=(\d+)$/m.exec(t)[1]); assert.equal(t.match(/^=INTERVAL=$/gm).length, t.match(/^PERCENT_FTP_LO=\d+$/gm).length); assert.doesNotMatch(t, /[^\x20-\x7e\n]/); }
    const v = await call('view'), days = v.days.filter(d => d.steps.length);
    for (const [name, b] of files.mywhoosh) { const t = b.toString(), date = /\d{4}-\d\d-\d\d/.exec(name)[0], d = days.find(x => x.date === date); assert.doesNotMatch(t, /<(Warmup|Cooldown)/); if (d) assert.equal([...t.matchAll(/Duration="(\d+)"/g)].reduce((a, m) => a + +m[1], 0), d.min * 60); }
    assert.equal(v.outdated, null);
    const r = await call('outbox', { to: 'zwift' }), now = readdirSync(Z); assert.ok(now.includes('Mine.zwo')); assert.ok(!now.includes('LegRoom 2027-01-02 Threshold.zwo')); assert.equal(now.length, r.count + 1); assert.equal(shown.length, 3);
    const d = days.find(x => !x.today), w = await change({ op: 'set_session', date: d.date, kind: 'recovery', minutes: 45 }); assert.equal(w.outdated.to, 'zwift'); assert.ok(w.outdated.count >= 1);
    await call('outbox', { to: 'zwift' }); assert.equal((await call('view')).outdated, null);
  } finally { delete process.env.RIDE_PLANNER_OUTBOX; delete process.env.RIDE_PLANNER_ZWIFT; for (const x of [box, zwift]) rmSync(x, { recursive: true }); }
});
test('finished rides come from MyWhoosh’s own folder and from a plugged-in Garmin', async () => {
  await call('wipe', { sure: true });
  const home = mkdtempSync(path.join(tmpdir(), 'local-')), data = path.join(home, 'Packages', 'MyWhooshTechnologyService.abc_x', 'LocalCache', 'Local', 'MyWhoosh', 'Content', 'Data'), was = process.env.LOCALAPPDATA, old = n => new Date(Date.now() - n * 36e5);
  mkdirSync(data, { recursive: true }); process.env.LOCALAPPDATA = home;
  const put = (f, t, when) => { writeFileSync(f, t); utimesSync(f, when, when); }, one = path.join(data, 'MyNewActivity-5.1.0.tcx'); // the reader looks at what is inside, so text will do here
  const drive = mkdtempSync(path.join(tmpdir(), 'drive-')), G = path.join(drive, 'Garmin'); mkdirSync(path.join(G, 'Activities'), { recursive: true }); writeFileSync(path.join(G, 'GarminDevice.xml'), '<Device><Model><Description>Edge 530</Description></Model></Device>');
  try {
    put(one, tcx, old(5));
    const r = await call('rides'), f = r.suggested.find(x => x.name === 'MyWhoosh'); assert.equal(f.path, data);
    assert.equal((await call('folders', { path: f.path })).folders[0].rides, 1); assert.ok(!(await call('rides')).suggested.some(x => x.name === 'MyWhoosh'));
    put(one, tcx.replaceAll('2027-01-17', '2027-01-18'), old(2)); // the next ride in a file with the same name and size
    assert.equal((await call('folders/scan', {})).folders[0].rides, 2); assert.equal((await call('folders/scan', {})).folders[0].rides, 2);
    assert.equal((await call('device/rides', {})).status, 404);
    process.env.RIDE_PLANNER_DRIVES = drive; put(path.join(G, 'Activities', 'a.gpx'), gpx('Garmin').replaceAll('2027-01-17', '2027-01-15'), old(1));
    assert.deepEqual([await call('device/rides', {}), await call('device/rides', {})].map(x => x.count), [1, 0]);
    const mine = store.rides().find(x => x.source === 'garmin'); assert.ok(mine); // so its switch decides whether an AI sees it
    store.removeRide(mine.id); store.setDoc('folders:seen', []); assert.equal((await call('device/rides', {})).count, 0); // removed stays removed
  } finally { delete process.env.RIDE_PLANNER_DRIVES; if (was === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = was; for (const x of [home, drive]) rmSync(x, { recursive: true }); }
});
test('a ride taken out doesn’t come back another way, unless the rider imports it', () => {
  const s = openStore(':memory:'), r = { source: 'garmin', ext: '1', start: '2027-01-15T09:00', name: 'Loop', min: 60 };
  s.removeRide(s.addRide(r, { quiet: true }).id);
  assert.equal(s.addRide({ ...r, source: 'file', ext: null, start: '2027-01-15T09:01' }, { quiet: true }).added, false);
  assert.equal(s.addRide({ ...r, source: 'file', ext: null }).added, true);
  assert.equal(s.addRide({ ...r, source: 'garmin', ext: null, name: 'other' }, { quiet: true }).added, false); s.close();
});
test('explaining today without an AI repeats nothing worked out from rides', () => {
  const week = { days: [{ today: true, name: 'Easy ride', min: 60, reasons: [['Building up', 'It aims for about 7.3 hours.'], ['Goal', 'Adds easy time towards 7.3 hours this week.'], ['Calendar', 'Nothing booked.'], ['Why easy', 'It comes the day after a hard ride, so your legs get a break. If you can’t talk in full sentences, slow down.']] }] };
  const { reply } = quick('why today?', { today: '2027-01-19', week }); assert.ok(!reply.includes('7.3')); assert.match(reply, /Adds easy time this week\.\nCalendar: Nothing booked/); assert.ok(!reply.includes('hard ride')); assert.match(reply, /Why easy: If you can’t talk/);
});
test('sync with the iPhone stays out of sight, and can’t be started, until it is switched on', () => alone({}, async ({ at, ask }) => {
  assert.match(await (await fetch(at + '/')).text(), /data-phone="no"/); assert.equal((await ask('link', {})).status, 404);
}));
test('leaving event names on is agreed for one AI company, also on a fresh app', () => alone({}, async ({ ask, s }) => {
  s.setSecret('groq', 'k'); s.setSecret('anthropic', ''); await ask('ai/titles', { on: true }); assert.equal((await ask('settings')).ai.titles, true);
  await ask('ai', { provider: 'gemini' }); assert.equal((await ask('settings')).ai.titles, false);
}));
test('a ride file without an average heart rate still gets one', () => {
  assert.equal(rideFromFit({ sessions: [{ start_time: '2027-01-17T09:00:00Z', total_timer_time: 1800, sport: 'cycling' }], records: [{ heart_rate: 120 }, { heart_rate: 140 }, {}] }).hr, 130);
});

test('the names of calendar events reach an AI only while the rider allows it', async () => {
  await call('wipe', { sure: true }); await change({ op: 'finish_setup' }, { op: 'add_event', date: '2027-01-20', title: 'Secret clinic', start: '09:00', end: '10:00' });
  store.setSecret('groq', 'k'); await call('ai', { provider: 'groq' }); aiAnswer = { reply: 'You have Secret clinic on Wednesday.', changes: [] };
  const sent = () => JSON.stringify(aiSaw.messages);
  await call('chat', { text: 'one' }); assert.ok(!sent().includes('Secret clinic')); assert.match(sent(), /09:00/);
  assert.equal((await call('ai/titles', { on: 'yes' })).ai.titles, false);
  assert.equal((await call('ai/titles', { on: true })).ai.titles, true);
  await call('chat', { text: 'two' }); assert.ok(sent().includes('Secret clinic'));
  await call('ai', { provider: 'gemini' }); assert.equal((await call('settings')).ai.titles, false); await call('ai', { provider: 'groq' }); // another company is another decision
  await call('ai/titles', { on: true }); await call('ai/titles', { on: false }); await call('chat', { text: 'three' }); assert.ok(!sent().includes('Secret clinic') && !sent().includes('two')); // an earlier answer may repeat a name
  await call('wipe', { sure: true });
});
test('the included AI: off without its service, asks first, never gets a service’s data, and stops when told to', async () => {
  await call('wipe', { sure: true }); await change({ op: 'finish_setup' });
  let s = await call('settings'); assert.equal(s.ai.provider, 'groq'); assert.ok(!s.ai.options.some(o => o.included)); assert.equal((await call('ai', { provider: 'included' })).status, 400); assert.equal((await call('ai/agree', { on: true })).status, 400);
  process.env.LEGROOM_AI_URL = 'http://127.0.0.1:9';
  try {
    let v = await call('view'); assert.deepEqual([v.ai, v.aiAsk], [true, true]);
    aiSaw = null; aiAnswer = { reply: 'Hello.', changes: [] };
    const no = await call('chat', { text: 'hi' }); assert.deepEqual([no.messages.at(-1).text, aiSaw], [HELP, null]); await call('chat', { text: 'I slept 4 hours' }); assert.equal(aiSaw, null); await call('chat', undefined, 'DELETE'); // saying no costs nothing, and nothing is sent
    store.setNight('garmin', '2027-01-19', { sleep: 3.3, hrv: 'low', ms: 41 });
    s = await call('ai/agree', { on: true }); assert.deepEqual([s.ai.ask, s.ai.provider], [false, 'included']); assert.equal((await call('sources/garmin/ai', { on: true })).status, 400);
    store.setDoc('sharing', { on: ['garmin'], ever: ['garmin'], who: INCLUDED.who, from: 0 }); // even if the setting were forced on
    v = await call('chat', { text: 'one' }); assert.equal(v.messages.length, 2); assert.equal(aiSaw.provider.id, 'included'); assert.match(aiSaw.key, /^[0-9a-f-]{36}$/); assert.ok(!JSON.stringify(aiSaw.messages).includes('3.3') && !JSON.stringify(aiSaw.messages).includes('Garmin'));
    const id = aiSaw.key; await call('chat', { text: 'two' }); assert.equal(aiSaw.key, id); assert.ok(!JSON.stringify(await call('settings')).includes(id));
    await call('ai/titles', { on: true }); aiSaw = null; await call('ai/agree', { on: false }); await call('chat', { text: 'three' }); assert.equal(aiSaw, null); assert.equal((await call('settings')).ai.titles, false);
    await call('ai/agree', { on: true }); await call('chat', { text: 'four' }); assert.ok(!JSON.stringify(aiSaw.messages).includes('two'));
    store.setSecret('groq', 'k'); await call('ai', { provider: 'groq' }); assert.equal((await call('view')).aiAsk, false); // a rider's own key still works
  } finally { process.env.LEGROOM_AI_URL = ''; await call('wipe', { sure: true }); }
});

test('answers saved before version 0.9 may repeat event names, so they aren’t sent again', async () => {
  const s = openStore(':memory:'); s.addMessage('me', 'hi'); s.addMessage('ai', 'You have Secret clinic on Friday.', null); s.setSecret('groq', 'k'); s.setDoc('ai', { provider: 'groq' });
  let saw; const web = await new Promise(ok => { const w = createApp(s, { clock: () => now, weather: async () => ({}), background: false, ask: async o => { saw = JSON.stringify(o.messages); return { reply: 'Hello.', changes: [] }; } }).listen(0, '127.0.0.1', () => ok(w)); });
  const r = await fetch(`http://127.0.0.1:${web.address().port}/api/chat`, { method: 'POST', headers: { 'x-ride-planner': '1', 'content-type': 'application/json' }, body: '{"text":"new"}' });
  assert.equal(r.status, 200); assert.ok(saw.includes('new') && !saw.includes('Secret clinic')); assert.equal((await r.json()).messages.length, 4); // the rider still sees them
  web.close(); web.closeAllConnections(); s.close();
});

test('quick help: days and times are read correctly', () => {
  const t = '2027-01-19'; // a Tuesday
  assert.deepEqual(['today', 'tomorrow', 'on Friday', 'on Monday', 'next Thursday', 'Tues', 'soon'].map(x => dayIn(x, t)), [t, '2027-01-20', '2027-01-22', '2027-01-25', '2027-01-28', t, null]);
  assert.deepEqual(['9 to 12', '5-10pm', '5pm to 10pm', '9-5', '17:00 to 22:30', '9.30am until 1pm', '30 to 40', 'later'].map(spanIn), [[540, 720], [1020, 1320], [1020, 1320], [540, 1020], [1020, 1350], [570, 780], null, null]);
});

test('quick help: common requests become changes, and it asks instead of guessing', () => {
  const q = text => quick(text, { today: '2027-01-19', week: { days: [{ today: true, name: 'Easy ride', min: 60, reasons: [['Recovery', '20 out of 100 from 3.3 h sleep.'], ['Calendar', 'Nothing booked.']] }] } });
  assert.deepEqual(q('I have an exam on Friday, 9 to 12, and keep Thursday easy').changes, [{ op: 'set_session', date: '2027-01-21', kind: 'recovery' }, { op: 'add_event', date: '2027-01-22', title: 'Exam', start: '09:00', end: '12:00', draining: true }]);
  assert.deepEqual(q('I slept five and a half hours and my legs are heavy').changes, [{ op: 'checkin', sleep: 5.5, legs: 'heavy' }]);
  assert.deepEqual(q('I can ride 4 hours this week').changes, [{ op: 'add_goal', type: 'hours', target: 4 }]);
  assert.deepEqual(q('move my long ride to Sunday').changes, [{ op: 'set_session', date: '2027-01-24', kind: 'long' }]);
  assert.deepEqual(q('I have a fever').changes, [{ op: 'set_session', date: '2027-01-19', kind: 'rest' }]);
  for (const [text, reply] of [['I have an exam on Friday', /When on Friday/], ['I slept badly', /How many hours/], ['I have less time this week', /How many hours/], ['Why is today like this?', /Easy ride, 1 h[^]*Nothing booked/], ['my legs aren’t heavy', HELP], ['write me a poem', HELP]]) {
    const r = q(text); assert.deepEqual(r.changes, []); typeof reply === 'string' ? assert.equal(r.reply, reply) : assert.match(r.reply, reply);
  }
});

test('the chat works with no AI, changes nothing by itself, and an AI added later never sees that part', async () => {
  await call('wipe', { sure: true }); await change({ op: 'finish_setup' }); aiSaw = null;
  assert.equal((await call('view')).ai, false);
  const v = await call('chat', { text: 'I slept 4 hours and my legs are heavy' }), m = v.messages.at(-1);
  assert.equal(aiSaw, null); assert.equal(m.state, 'open'); assert.ok(m.notes.length); assert.equal(store.state().checks['2027-01-19'], undefined);
  await call('chat/' + m.id, { use: true }); assert.deepEqual(store.state().checks['2027-01-19'], { sleep: 4, legs: 'heavy' });
  store.setNight('garmin', '2027-01-19', { sleep: 3.3, hrv: 'low', ms: 41 }); await change({ op: 'clear_checkin' }); await call('chat', { text: 'Why is today like this?' }); assert.doesNotMatch(JSON.stringify(store.messages()), /3\.3|HRV/); // so nothing of a service's is left when it is disconnected
  store.setSecret('groq', 'k'); await call('ai', { provider: 'groq' }); aiAnswer = { reply: 'Hello.', changes: [] };
  await call('chat', { text: 'and now' }); assert.ok(!JSON.stringify(aiSaw.messages).includes('my legs are heavy'));
  await call('wipe', { sure: true });
});
