// One plan on two devices. A computer and a phone are both run here, and talk over a real socket. All data is made up.
import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { createApp } from '../server/app.js';
import { createDoor, near } from '../server/door.js';
import { readCode } from '../server/link.js';
import { join, pieces, stamp, stampAll, whole } from '../server/merge.js';
import { open, seal, newKey } from '../server/seal.js';
import { freshState, openStore } from '../server/store.js';

process.env.LEGROOM_AI_URL = ''; // the real service is never used in tests

const now = new Date(2027, 0, 19, 7, 30), DAY = '2027-01-21';
const event = (uid, title, from, to, more = '') => `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:${title}\nDTSTART:${from}\nDTEND:${to}\n${more}END:VEVENT\n`;
const ics = (...e) => `BEGIN:VCALENDAR\n${e.join('')}END:VCALENDAR`.replace(/\n/g, '\r\n');
const lecture = uid => event(uid, 'Lecture', '20270121T090000Z', '20270121T120000Z', 'LOCATION:Secret Hall\n');

async function device(t, o = {}) {
  const store = openStore(':memory:'), app = createApp(store, { clock: () => now, weather: async () => ({}), background: false, phones: true, ...o });
  const server = await new Promise(ok => { const s = app.listen(0, '127.0.0.1', () => ok(s)); }), base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (path, body, method = body === undefined ? 'GET' : 'POST') => { const r = await fetch(base + path, { method, headers: { 'x-ride-planner': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  t.after(() => { server.close(); server.closeAllConnections(); o.door?.close(); store.close(); });
  return { store, app, call, link: app.link, change: (...changes) => call('change', { changes }), state: () => store.state() };
}
async function pair(t, { keep = 'computer', before = () => {} } = {}) {
  const wire = [], state = { online: true };
  const talk = ({ port, text }) => new Promise(ok => {
    wire.push(text); if (!state.online) return ok(null);
    const s = net.connect(port, '127.0.0.1', () => s.write(text + '\n')); let got = '';
    s.on('data', d => { got += d; }).on('end', () => { wire.push(got); ok(got.trim()); }).on('error', () => ok(null));
  });
  const pc = await device(t, { door: createDoor({ port: 0 }), device: 'My PC' }), phone = await device(t, { talk, device: 'iPhone' });
  await pc.change({ op: 'profile', ftp: 240, power: true }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  await phone.change({ op: 'profile', ftp: 200 }, { op: 'add_goal', type: 'hours', target: 9 }, { op: 'finish_setup' });
  await before(pc, phone);
  const { code, picture } = await pc.call('link', {});
  assert.ok(picture.size > 20 && picture.path.startsWith('M'));
  await phone.link.meet(code, keep);
  return { pc, phone, wire, code, state, sync: async () => { await phone.link.sync(); } };
}
const agree = (a, b) => assert.deepEqual(pieces(a.state()), pieces(b.state()));

test('a plan survives being taken apart and put back', () => {
  const s = freshState(); s.setup = true;
  Object.assign(s.profile, { ftp: 250, ftpFrom: [{ source: 'garmin' }], trainer: true, from: { trainer: [{ source: 'garmin' }] }, place: 'Leeds', lat: 53.8, lon: -1.5 });
  s.goals = [{ id: 'gb', type: 'hours', target: 6 }, { id: 'ga', type: 'own', name: 'Enjoy it' }]; s.locks[DAY] = { kind: 'rest', min: 0, from: [{ source: 'whoop' }] }; s.skips[DAY] = true;
  s.events = [{ id: 'e1', title: 'Exam', date: DAY, start: 540, end: 600, draining: true }]; s.marks.c1 = { ignore: true, date: DAY }; s.away['t/1'] = true; s.checks[DAY] = { sleep: 7, legs: 'ok', from: { sleep: [{ source: 'garmin' }] } }; s.later = { a: 1 };
  assert.deepEqual(whole(pieces(s)), s);
});

test('for each part of the plan the later change wins, whichever way round they are joined', () => {
  const base = freshState(); base.goals = [{ id: 'g1', type: 'own', name: 'Old' }]; base.locks[DAY] = { kind: 'rest', min: 0 };
  const edit = (at, f) => { const s = structuredClone(base), start = stampAll(base, 1000); f(s); return [s, stamp(start, base, s, at)]; };
  const [a, A] = edit(2000, s => { s.goals[0].name = 'From A'; s.profile.ftp = 210; delete s.locks[DAY]; s.goals.push({ id: 'gx', type: 'hours', target: 5 }); });
  const [b, B] = edit(3000, s => { s.goals[0].name = 'From B'; s.profile.maxHr = 190; s.goals.push({ id: 'gy', type: 'hours', target: 8 }); });
  const one = join(a, A, { parts: pieces(b), ...B }), two = join(b, B, { parts: pieces(a), ...A });
  assert.deepEqual(one.state, two.state);
  assert.equal(one.state.goals[0].name, 'From B'); assert.equal(one.state.profile.ftp, 210); assert.equal(one.state.profile.maxHr, 190);
  assert.deepEqual(one.state.locks, {}); assert.deepEqual(one.state.goals.filter(g => g.type === 'hours').map(g => g.target), [8]);
  assert.deepEqual(join(one.state, one.stamps, { parts: pieces(two.state), ...two.stamps }).took, []);
});

test('a device whose clock is behind still counts as later once it has seen the other’s change', () => {
  const a = freshState(), s1 = stampAll(a, 9e12), b = structuredClone(a); b.profile.ftp = 222;
  const s2 = stamp({ ...s1 }, a, b, 1000); assert.ok(s2.at['profile/ftp'] > 9e12);
});

test('messages open only with the right key, unchanged and in the right place', () => {
  const k = newKey(), s = seal(k, 'Café', 'up'), b = Buffer.from(s, 'base64'); b[14] ^= 1;
  assert.equal(open(k, s, 'up'), 'Café');
  for (const x of [open(newKey(), s, 'up'), open(k, s, 'down'), open(k, b.toString('base64'), 'up'), open(k, 'junk', 'up'), open(k, '', 'up')]) assert.equal(x, null);
});

test('linking keeps the plan the rider picked, and undo brings the other back', async t => {
  const { pc, phone } = await pair(t); agree(pc, phone);
  assert.equal(phone.state().profile.ftp, 240); assert.equal(phone.state().goals.length, 1); assert.equal(phone.state().goals[0].target, 6);
  assert.equal((await phone.call('link')).name, 'My PC'); assert.equal((await pc.call('link')).name, 'iPhone'); assert.equal((await pc.call('link')).code, undefined);
  await phone.call('undo', {}); assert.equal(phone.state().profile.ftp, 200);
  const other = await pair(t, { keep: 'phone' }); agree(other.pc, other.phone); assert.equal(other.pc.state().profile.ftp, 200); assert.equal(other.pc.state().goals[0].target, 9);
});

test('changes on both sides meet, deletions included', async t => {
  const { pc, phone, sync, state } = await pair(t);
  await pc.change({ op: 'set_session', date: DAY, kind: 'vo2', minutes: 60 }); await phone.change({ op: 'checkin', sleep: 5, legs: 'heavy' }, { op: 'add_event', title: 'Dentist', date: DAY, start: '15:00', end: '16:00' });
  await sync(); agree(pc, phone);
  assert.equal(phone.state().locks[DAY].kind, 'vo2'); assert.equal(pc.state().checks['2027-01-19'].legs, 'heavy'); assert.equal(pc.state().events[0].title, 'Dentist');
  state.online = false; await assert.rejects(sync(), /couldn’t be reached/); assert.match((await phone.call('link')).error, /same Wi-Fi/);
  await phone.change({ op: 'free_day', date: DAY }); await pc.change({ op: 'remove_event', id: pc.state().events[0].id }, { op: 'profile', wet: 'none' });
  state.online = true; await sync(); agree(pc, phone);
  assert.deepEqual(pc.state().locks, {}); assert.deepEqual(phone.state().events, []); assert.equal(phone.state().profile.wet, 'none'); assert.equal((await phone.call('link')).error, null);
  const week = d => d.call('view').then(v => v.days.map(x => [x.date, x.kind, x.min, x.start]));
  assert.deepEqual(await week(pc), await week(phone));
});

test('undo takes back only what was done on that device', async t => {
  const { pc, phone, sync } = await pair(t);
  await pc.change({ op: 'profile', maxHr: 188 }); await phone.change({ op: 'profile', wet: 'any' }); await sync();
  await pc.call('undo', {}); await sync(); agree(pc, phone);
  assert.equal(phone.state().profile.maxHr, null); assert.equal(phone.state().profile.wet, 'any');
});

test('a lecture in both calendars counts once, the rest are joined, and places stay behind', async t => {
  const { pc, phone, sync, wire } = await pair(t, { before: async (pc, phone) => {
    await pc.call('feeds', { name: 'Uni', ics: ics(lecture('a'), event('b', 'Lab', '20270122T140000Z', '20270122T160000Z')) });
    await phone.call('feeds', { name: 'Phone', ics: ics(lecture('z'), event('c', 'Shift', '20270123T100000Z', '20270123T180000Z')) });
  } });
  await sync();
  const events = async d => (await d.call('view')).days.flatMap(x => x.events.map(e => [x.date, e.id, e.title, e.away]));
  assert.deepEqual((await events(pc)).sort(), (await events(phone)).sort()); assert.deepEqual((await events(pc)).map(e => e[2]).sort(), ['Lab', 'Lecture', 'Shift']);
  assert.match((await pc.call('view')).days.flatMap(d => d.events).find(e => e.title === 'Shift').calendar, /from your iPhone/);
  const id = (await events(phone)).find(e => e[2] === 'Lecture')[1];
  await phone.change({ op: 'mark_event', id, draining: true }); await sync();
  assert.equal((await pc.call('view')).days.flatMap(d => d.events).find(e => e.title === 'Lecture').draining, true);
  assert.ok(!JSON.stringify([pc.store.getDoc('peer:events'), phone.store.getDoc('peer:events')]).includes('Secret Hall'));
  assert.ok(!wire.some(x => /Lecture|Shift/.test(x) || /Lecture|Shift/.test(Buffer.from(x, 'base64').toString('latin1'))));
});

const typed = { source: 'typed', start: '2027-01-17T09:00', name: 'Loop', sport: 'cycling', bike: true, min: 90, effort: 'steady' }, garmin = { ...typed, source: 'garmin', ext: '11', start: '2027-01-16T09:00', name: 'From the watch', best20: 250 };
test('rides, ratings and removals go both ways', async t => {
  const { pc, phone, sync } = await pair(t, { before: pc => { pc.store.addRide(typed); } });
  assert.equal(phone.store.rides().length, 1);
  phone.store.rateRide(phone.store.rides()[0].id, 'hard'); await sync(); assert.equal(pc.store.rides()[0].effort, 'hard');
  pc.store.removeRide(pc.store.rides()[0].id); await sync(); assert.equal(phone.store.rides().length, 0); await sync(); assert.equal(pc.store.rides().length, 0);
  phone.store.addRide(typed); await sync(); await sync(); assert.equal(pc.store.rides().length, 1);
});

test('a service connected on one device helps the plan on both, keeps its source, and goes when it is disconnected', async t => {
  let saw;
  const { pc, phone, sync, wire } = await pair(t, { before: pc => { pc.store.setSecret('garmin', 'made-up-garmin-key'); pc.store.addRide(garmin); pc.store.setNight('garmin', '2027-01-19', { sleep: 4.4, hrv: 'low' }); pc.store.setNight('whoop', '2027-01-19', { sleep: 3 }); } });
  assert.equal(phone.store.rides()[0].source, 'garmin'); assert.equal((await phone.call('view')).check.from.sleep, 'Garmin'); assert.equal((await phone.call('view')).check.sleep, 4.4);
  assert.ok(!phone.store.hasData('whoop')); // it isn't connected on the computer any more
  const s = (await phone.call('settings')).sources.find(x => x.id === 'garmin'); assert.deepEqual([s.on, s.stored, s.borrowed, s.sharing], [false, true, true, false]);
  assert.deepEqual((await phone.call('view')).withheld, ['Garmin']); assert.equal(phone.store.secrets().garmin, undefined);
  assert.ok(!wire.map(x => Buffer.from(x, 'base64').toString('latin1')).join().includes('made-up'));
  await phone.call('sources/garmin', undefined, 'DELETE'); await sync(); assert.ok(!phone.store.hasData('garmin')); assert.ok(pc.store.hasData('garmin')); // refused here, untouched there
  const two = await pair(t, { before: pc => { pc.store.setSecret('garmin', 'k'); pc.store.addRide(garmin); } });
  await two.pc.call('sources/garmin', undefined, 'DELETE'); await two.sync(); assert.equal(two.phone.store.rides().length, 0);
});

test('rides copied off a plugged-in Garmin stay on the computer when the phone has Garmin connected', async t => {
  const { pc, phone, sync } = await pair(t, { before: pc => { pc.store.addRide({ ...garmin, ext: 'usb:' + garmin.start }); } });
  phone.store.setSecret('garmin', 'k'); phone.link.connected('garmin'); await sync(); await sync(); assert.equal(pc.store.rides().length, 1);
  await phone.call('link', undefined, 'DELETE'); assert.equal(pc.store.rides().length, 1);
});

test('stopping on either device takes back what was lent and leaves each its own plan', async t => {
  const { pc, phone, code } = await pair(t, { before: pc => { pc.store.setSecret('garmin', 'k'); pc.store.addRide(garmin); } });
  await phone.call('link', undefined, 'DELETE');
  for (const d of [pc, phone]) { assert.equal((await d.call('link')).on, false); assert.equal(d.store.secrets().link, undefined); assert.equal(d.state().profile.ftp, 240); }
  assert.equal(phone.store.rides().length, 0); assert.equal(pc.store.rides().length, 1);
  await assert.rejects(phone.link.meet(code, 'computer'), /couldn’t be reached|didn’t recognise/); // the old code is spent
  const two = await pair(t); await two.pc.call('link', undefined, 'DELETE'); await two.sync(); assert.equal((await two.phone.call('link')).on, false); assert.equal(two.phone.state().profile.ftp, 240);
});

test('deleting everything on one device leaves the other alone', async t => {
  const { pc, phone } = await pair(t);
  await phone.call('wipe', { sure: true }); assert.equal(phone.state().setup, false); assert.equal(pc.state().setup, true); assert.equal((await pc.call('link')).on, false);
});

test('strangers and repeats get nothing', async t => {
  const { pc, phone, wire, sync } = await pair(t); await sync();
  const last = wire.at(-2); assert.equal(pc.link.hear(last), null); // the same message again
  assert.equal(pc.link.hear('GET / HTTP/1.1'), null); assert.equal(pc.link.hear(seal(newKey(), '{"v":1,"n":9e15}', 'legroom 1 up')), null);
  assert.equal(phone.link.hear(last), null);
  assert.throws(() => readCode('https://example.com'), /isn’t a LegRoom code/); assert.throws(() => readCode('legroom:2:' + newKey() + ':1:a'), /versions/);
  assert.equal((await phone.call('link', {})).status, 400);
});

test('nothing listens, and nothing is stamped, until the rider links a phone', async t => {
  const door = createDoor({ port: 0 }); let opened = 0; const pc = await device(t, { door: { ...door, open: h => { opened++; return door.open(h); } } });
  await pc.change({ op: 'finish_setup' }); assert.equal(opened, 0); assert.equal(pc.store.getDoc('stamps', null), null);
  assert.ok((await pc.call('link', {})).code); assert.equal(opened, 1); assert.equal((await pc.call('link?only=code', undefined, 'DELETE')).code, undefined);
});

test('both devices make the same week after a calendar moves, and news read on one is read on the other', async t => {
  const lectures = hour => ics(event('u1', 'Seminar', `20270121T${hour}0000Z`, `20270121T${+hour + 3}0000Z`), event('u2', 'Lab', '20270120T080000Z', '20270120T180000Z'));
  const { pc, phone, sync } = await pair(t, { before: pc => { pc.store.addFeed({ name: 'Uni', url: 'https://example.com/a.ics', ics: lectures('08') }); } });
  const week = async d => { const v = await d.call('view'); return { days: v.days.map(d => [d.date, d.kind, d.min, d.start]), news: v.news }; };
  assert.deepEqual(await week(phone), await week(pc)); await sync();
  const [feed] = pc.store.feeds(), wide = ics(event('u1', 'Seminar', '20270121T060000Z', '20270121T220000Z'), event('u2', 'Lab', '20270120T080000Z', '20270120T180000Z'), event('u3', 'Trip', '20270123T060000Z', '20270123T220000Z'));
  await new Promise(ok => setTimeout(ok, 5)); pc.store.refreshFeed(feed.id, wide);
  await sync();
  const a = await week(pc), b = await week(phone);
  assert.ok(a.news.length, 'the calendar moved something'); assert.deepEqual(b, a);
  await phone.call('news', {}); await sync();
  assert.deepEqual((await week(pc)).news, []); assert.deepEqual(await week(pc), await week(phone));
});

test('regular commitments added on each device both survive', async t => {
  const { pc, phone, sync } = await pair(t), at = (d, title, days) => d.store.save({ ...d.state(), routine: [...d.state().routine, { id: 'r-' + title, title, days, start: 540, end: 600 }] });
  at(pc, 'Work', [0]); at(phone, 'Choir', [2]); await sync(); agree(pc, phone);
  assert.deepEqual(pc.state().routine.map(r => r.title).sort(), ['Choir', 'Work']);
});

const nights = [{ date: '2027-01-19', sleep: 4, hrv: 'low', ms: 30 }];
const lend = (pc, id = 'whoop') => { pc.store.setSecret(id, { access: 'made-up' }); for (const n of nights) pc.store.setNight(id, n.date, n); };

test('a week that a service shaped is never taken back once the service is disconnected', async t => {
  const { pc, phone, sync } = await pair(t, { before: d => lend(d) }), monday = '2027-01-18', from = [{ source: 'whoop' }];
  assert.deepEqual(phone.link.view().borrowed, ['whoop']);
  const look = d => d.store.setDoc('calendar:seen', { [monday]: { events: {}, settled: { [DAY]: { kind: 'vo2', min: 60 } }, from, at: Date.now() + 5000 } });
  look(phone); await sync(); assert.ok(pc.store.getDoc('calendar:seen')[monday].settled, 'shared while both may have it');
  look(phone); await pc.call('sources/whoop', undefined, 'DELETE'); await sync(); await sync();
  for (const d of [pc, phone]) { assert.equal(d.store.getDoc('calendar:seen')[monday]?.from?.length ?? 0, 0); assert.equal(d.store.hasData('whoop'), false); }
  look(pc); await sync(); assert.equal(phone.store.getDoc('calendar:seen')[monday]?.settled ?? null, null, 'nor sent by a device that isn’t connected to it');
});

test('stopping on the computer reaches the phone when they next meet, and the other way round', async t => {
  const a = await pair(t, { before: d => lend(d) });
  await a.pc.call('link', undefined, 'DELETE');
  assert.equal(a.pc.link.view().on, false); assert.equal(a.phone.store.hasData('whoop'), true);
  await a.sync();
  assert.equal(a.phone.link.view().on, false); assert.equal(a.phone.store.hasData('whoop'), false); assert.equal(a.pc.store.secrets().bye, undefined); assert.equal(a.pc.store.hasData('whoop'), true);

  const b = await pair(t, { before: (pc, phone) => lend(phone) });
  assert.equal(b.pc.store.hasData('whoop'), true);
  b.state.online = false; await b.phone.link.leave(); assert.equal(b.pc.link.view().on, true);
  b.state.online = true; await b.phone.link.tidy();
  assert.equal(b.pc.link.view().on, false); assert.equal(b.pc.store.hasData('whoop'), false); assert.equal(b.phone.store.secrets().bye, undefined);
});

test('borrowed data goes after a long time apart, and comes back at the next sync', async t => {
  const { phone, sync } = await pair(t, { before: d => lend(d) });
  phone.link.tidy(Date.now() + 61 * 864e5); assert.equal(phone.store.hasData('whoop'), false);
  await sync(); assert.equal(phone.store.hasData('whoop'), true);
});

test('a lent ride never takes over one the rider already had', async t => {
  const ride = { start: '2027-01-17T09:00', min: 60, name: 'Loop', bike: true };
  const { phone } = await pair(t, { before: (pc, phone) => { lend(pc, 'garmin'); pc.store.addRide({ ...ride, source: 'garmin', ext: 'g1' }); phone.store.addRide({ ...ride, source: 'file' }); } });
  await phone.link.leave();
  assert.deepEqual(phone.store.rides().map(r => r.source), ['file']);
});

test('only nearby addresses may call', () => {
  for (const a of ['192.168.1.4', '::ffff:10.0.0.2', '172.20.1.1', '100.100.1.1', '127.0.0.1', '::1', 'fe80::1']) assert.ok(near(a), a);
  for (const a of ['8.8.8.8', '::ffff:81.2.3.4', '172.32.0.1', '100.128.0.1', '2a00:1450::1', undefined]) assert.ok(!near(a), String(a));
});

test('an AI is not given a plan kept close to what a service shaped, even when its data has gone', async t => {
  let saw; const d = await device(t, { ask: async o => { saw = JSON.stringify(o.messages); return { reply: 'Hello.', changes: [] }; } });
  await d.change({ op: 'profile', ftp: 240, power: true }, { op: 'add_goal', type: 'hours', target: 6 }, { op: 'finish_setup' });
  d.store.setSecret('groq', 'k'); await d.call('ai', { provider: 'groq' });
  const plan = (await d.call('view')).days.filter(x => !x.past), other = Object.fromEntries(plan.map((x, i) => [x.date, plan[(i + 1) % plan.length]]).map(([date, x]) => [date, { kind: x.kind, min: x.min }]));
  const told = async from => { d.store.clearMessages(); d.store.setDoc('calendar:seen', other && from !== null ? { '2027-01-18': { events: {}, settled: other, from, at: 1 }, '2027-01-25': { events: {}, settled: null, from: [], at: 1 } } : {}); const r = await d.call('chat', { text: 'What is on this week?' }); assert.equal(r.status, 200, r.error); return saw; };
  const plain = await told(null);
  assert.notEqual(await told([]), plain, 'the plan kept close to does change what is sent');
  assert.equal(await told([{ source: 'whoop' }]), plain);
});
