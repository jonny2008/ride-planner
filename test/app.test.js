import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before } from 'node:test';
import { createApp } from '../server/app.js';
import { applyChanges } from '../server/change.js';
import { Answer, ask, readAnswer, toChange } from '../server/coach.js';
import { PROVIDERS, provider } from '../server/providers.js';
import { eventsFor } from '../server/calendar.js';
import { readActivities, readHrv, readSleep } from '../server/garmin.js';
import { icsFor, zwoFor } from '../server/files.js';
import { best20, estimateFtp, fitness, loadSummary, normalizedPower, rideFromFit, readFit, withLoad } from '../server/rides.js';
import { freshState, openStore } from '../server/store.js';
import { readForecast } from '../server/weather.js';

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
  store.setSecret('groq', 'ak-secret'); const s = await call('keys', { garmin: 'gk-secret' }); assert.ok(s.garmin.key && s.ai.options.find(o => o.id === 'groq').key);
  for (const p of ['settings', 'view', 'export', 'rides']) assert.ok(!(await (await fetch(base + '/api/' + p)).text()).includes('secret'), p);
  await call('keys', { garmin: '' }); store.setSecret('groq', '');
});
test('forecast', () => assert.deepEqual(readForecast({ daily: { time: ['2027-01-20'], precipitation_sum: [7], precipitation_hours: [3], temperature_2m_max: [1] } }), { '2027-01-20': { rain: true, ice: true } }));

test('Garmin data reaches the AI only while sharing is on', async () => {
  await call('wipe', { sure: true });
  await change({ op: 'profile', ftp: 250 }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  store.setWellness('2027-01-19', { sleep: 3.3, hrv: 'low', ms: 41 });
  for (let i = 1; i < 40; i++) store.addRide({ source: 'garmin', ext: 'g' + i, start: `${new Date(Date.UTC(2027, 0, 19 - i)).toISOString().slice(0, 10)}T17:00`, name: 'Secret Garmin loop', sport: 'cycling', bike: true, min: 61, hr: 150, np: 211, best20: 263 });
  await call('rides', { date: '2027-01-17', time: '08:00', min: 45, name: 'Typed ride' });
  const sent = () => JSON.stringify(aiSaw.messages), data = () => JSON.parse(aiSaw.messages.at(-1).content[0].text.split('\n')[1]);
  aiAnswer = { reply: 'Your HRV was 41.', changes: [] };
  let v = await call('chat', { text: 'one' });
  assert.equal(v.sharing, false); assert.ok(v.check.score < 45); // the rider's own screen still uses it
  for (const w of ['Secret Garmin loop', '3.3', '211', '"low"']) assert.ok(!sent().includes(w), w);
  assert.ok(sent().includes('Typed ride')); assert.equal(data().recovery_out_of_100, null); assert.equal(data().recent_rides[0].planned, undefined);
  assert.ok(data().this_week.days.filter(d => d.ridden_minutes).length === 0);
  assert.equal((await call('garmin/ai', { on: true })).garmin.sharing, true);
  await call('chat', { text: 'two' }); assert.ok(sent().includes('Secret Garmin loop') && sent().includes('one')); assert.ok(data().fitness.fitness > 0);
  assert.equal((await call('garmin/ai', { on: 'yes' })).garmin.sharing, false);
  await call('chat', { text: 'three' });
  for (const w of ['Secret Garmin loop', 'two', 'HRV was 41']) assert.ok(!sent().includes(w), w);
  // Switching off while an answer is on its way drops that answer.
  await call('garmin/ai', { on: true });
  const real = aiAnswer; let go; aiAnswer = new Promise(ok => { go = ok; });
  const wait = call('chat', { text: 'four' }); await new Promise(ok => setTimeout(ok, 50)); await call('garmin/ai', { on: false }); go(real);
  assert.equal((await wait).status, 409); assert.ok(!(await call('view')).messages.some(m => m.text === 'four'));
  aiAnswer = real;
  // Disconnecting removes everything that came from Garmin, and nothing else.
  assert.equal((await call('garmin', undefined, 'DELETE')).garmin.stored, false);
  const r = await call('rides'); assert.deepEqual(r.rides.map(x => x.name), ['Typed ride']);
  v = await call('view'); assert.deepEqual([v.sharing, v.check.score, v.messages.length, v.goals.length], [null, null, 0, 1]);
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

test('sharing Garmin data is agreed per company, and never with one that may train on it', async () => {
  await call('wipe', { sure: true }); await change({ op: 'finish_setup' });
  store.setWellness('2027-01-19', { sleep: 3.3, hrv: 'low', ms: 41 });
  for (const p of PROVIDERS) store.setSecret(p.secret, 'k');
  aiAnswer = { reply: 'You slept 3.3 hours.', changes: [] };
  const sent = () => JSON.stringify(aiSaw.messages);
  await call('ai', { provider: 'groq' }); await call('garmin/ai', { on: true });
  await call('chat', { text: 'one' }); assert.equal(aiSaw.provider.id, 'groq'); assert.equal(aiSaw.key, 'k'); assert.ok(sent().includes('3.3'));
  for (const id of ['gemini', 'openrouter', 'mistral']) {
    const s = await call('ai', { provider: id }); assert.equal(s.garmin.sharing, false); assert.equal((await call('garmin/ai', { on: true })).status, 400);
    store.setDoc('garminAi', { on: true, who: provider(id).who, from: 0 }); // even if the setting were forced on
    await call('chat', { text: 'two' }); assert.equal(aiSaw.provider.id, id); assert.ok(!sent().includes('3.3'), id); assert.ok(!sent().includes('one'), id);
  }
  assert.equal((await call('ai', { provider: 'claude-haiku' })).garmin.sharing, false); await call('garmin/ai', { on: true });
  assert.equal((await call('ai', { provider: 'claude-opus' })).garmin.sharing, true); // same company, same agreement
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
