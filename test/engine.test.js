import assert from 'node:assert/strict';
import test from 'node:test';
import * as E from '../shared/engine.js';
import { LEVELS, TOPICS } from '../shared/science.js';
import { sunTimes } from '../shared/sun.js';

process.env.TZ = 'Europe/London'; // the made-up days are in British time

export function week(over = {}) {
  const dates = Array.from({ length: 7 }, (_, i) => E.addDays('2027-01-18', i));
  const ev = { 1: [[540, 720], [780, 900]], 2: [[600, 660], [840, 1020]], 3: [[540, 780], [840, 1020, true]], 4: [[660, 780], [1140, 1320]], 5: [[840, 1080]], 6: [[780, 960]] };
  return {
    monday: dates[0], dates, today: 1, now: 450, check: { sleep: 7.5, hrv: 'balanced', legs: 'ok' }, load: 'usual',
    profile: { ftp: 250, power: true, trainer: true, earliest: 390, latest: 1290, prefer: 'any' },
    goals: [{ id: 'a', type: 'ftp', target: 270 }, { id: 'b', type: 'hours', target: 7 }, { id: 'c', type: 'rest', target: 1 }], locks: {},
    days: dates.map((_, i) => ({ events: (ev[i] ?? []).map(([start, end, draining], n) => ({ id: `${i}${n}`, title: 'Busy', start, end, draining: !!draining })), done: i ? [] : [{ min: 60, bike: true, hard: false }], rain: i === 3, ice: false, dawn: 485, dusk: 985 })),
    ...over,
  };
}
const kinds = P => P.days.map(d => d.kind);
const fits = (w, P) => { for (const d of P.days) if (d.start != null && d.kind !== 'event') { assert.ok(d.start >= w.profile.earliest && d.start + d.min <= w.profile.latest); for (const e of w.days[d.i].events) assert.ok(d.start + d.min <= e.start - 30 || d.start >= e.end + 30, `${d.date} overlaps`); } };

test('a normal week meets the goals and fits the calendar', () => {
  const w = week(), P = E.plan(w); fits(w, P);
  assert.equal(P.days.length, 7);
  assert.equal(P.days.filter(d => E.KINDS[d.kind]?.hard).length, 2);
  assert.ok(P.days.some(d => d.kind === 'long'));
  const h = P.days.reduce((a, d) => a + d.min, 0) / 60; assert.ok(h > 6 && h < 8, h);
});
test('a bad night means nothing hard today', () => {
  const w = week({ check: { sleep: 4.5, hrv: 'low', legs: 'heavy' } }), P = E.plan(w); fits(w, P);
  assert.ok(E.readiness(w) < 45); assert.ok(!E.KINDS[P.days[1].kind].hard && P.days[1].kind !== 'long');
});
test('recovery uses only what is known', () => {
  assert.equal(E.readiness(week({ check: null })), null);
  assert.equal(E.readiness(week({ check: { sleep: null, hrv: null, legs: 'fresh' } })), 100);
});
test('missed rides are not crammed into the weekend', () => {
  const w = week({ today: 5, now: 420 }); const P = E.plan(w); fits(w, P);
  assert.ok(P.days.slice(5).reduce((a, d) => a + d.min, 0) <= 240); // 6 of 7 hours are missing
});
test('a ride already done today replaces the plan for today', () => {
  const w = week(); w.days[1].done = [{ min: 90, bike: true, hard: true }];
  const P = E.plan(w); assert.ok(P.days[1].past); assert.equal(P.days[1].min, 90);
  assert.ok(P.days.filter(d => E.KINDS[d.kind]?.hard).length <= 1);
});
test('future and past weeks work', () => {
  assert.equal(E.plan(week({ today: -1 })).days.filter(d => d.past).length, 0);
  assert.equal(E.plan(week({ today: 7 })).days.filter(d => d.past).length, 7);
});
test('a fixed session stays put, and says so when it no longer fits', () => {
  const w = week({ locks: { '2027-01-21': { kind: 'long', min: 300 } } }), P = E.plan(w);
  assert.equal(P.days[3].min, 300); assert.ok(P.days[3].clash);
  assert.match(E.reasons(w, P, 3)[0][1], /no free 5 h gap/);
});
test('an event this week is on the right day with an easy day before', () => {
  const w = week({ goals: [{ id: 'e', type: 'event', name: 'Race', date: '2027-01-23' }, { id: 'h', type: 'hours', target: 8 }] }), P = E.plan(w);
  assert.equal(P.days[5].kind, 'event'); assert.ok(P.days[4].min <= 60 && !E.KINDS[P.days[4].kind].hard);
});
test('hard days are kept apart', () => {
  const P = E.plan(week({ goals: [{ id: 'h', type: 'hours', target: 10 }] })); const k = kinds(P);
  for (let i = 1; i < 7; i++) assert.ok(!(E.KINDS[k[i]]?.hard && E.KINDS[k[i - 1]]?.hard));
});
test('session shapes add up to their length', () => {
  for (const k of Object.keys(E.KINDS)) for (const m of [20, 30, 45, 60, 65, 90, 150, 300]) { const s = E.segments(k, k === 'rest' ? 0 : m); if (k !== 'rest') assert.equal(s.reduce((a, x) => a + x[0], 0), m); assert.ok(s.every(x => x[0] > 0)); }
});
test('dates survive clock changes and bad input', () => {
  assert.equal(E.addDays('2026-03-28', 2), '2026-03-30'); assert.equal(E.daysBetween('2026-10-24', '2026-10-27'), 3);
  assert.equal(E.mondayOf('2027-01-24'), '2027-01-18'); assert.equal(E.parseDate('2027-02-30'), null);
});
test('sunrise and sunset are close to published London times', () => { // 21 Dec: 08:04, 15:53 GMT
  const s = sunTimes(new Date(2026, 11, 21), 51.5, -.12); assert.ok(Math.abs(s.dawn - 484) < 5 && Math.abs(s.dusk - 953) < 5, JSON.stringify(s));
  const j = sunTimes(new Date(2026, 5, 21), 51.5, -.12); assert.ok(Math.abs(j.dawn - 283) < 5 && Math.abs(j.dusk - 1281) < 5, JSON.stringify(j)); // 04:43, 21:21 BST
});
test('planning is quick', () => { const t = performance.now(); E.plan(week({ today: -1 })); assert.ok(performance.now() - t < 1500); });

test('the season counts back from the event', () => {
  const g = [{ id: 'e', type: 'event', name: 'Fondo', date: '2027-05-16' }, { id: 'h', type: 'hours', target: 8 }], s = E.season(g, '2027-01-19');
  assert.equal(s.weeks.length, 17); assert.deepEqual([...new Set(s.weeks.map(w => w.phase))], ['base', 'build', 'peak', 'taper']);
  assert.ok(s.weeks.every(w => w.hours <= 8)); assert.ok(s.weeks.filter(w => w.easy).length >= 3); assert.equal(s.weeks.at(-1).left, 0);
  assert.equal(E.season([], '2027-01-19'), null); assert.equal(E.season([{ ...g[0], date: '2026-01-01' }], '2027-01-19'), null);
  for (const [monday, hard] of [['2027-01-18', 2], ['2027-05-03', 2], ['2027-05-10', 1]]) {
    const dates = Array.from({ length: 7 }, (_, i) => E.addDays(monday, i)), w = week({ goals: g, monday, dates, today: -1 }), P = E.plan(w); fits(w, P);
    assert.ok(P.days.filter(d => E.KINDS[d.kind]?.hard).length <= hard, monday);
  }
});
test('strength fits around the riding', () => {
  const w = week({ goals: [{ id: 'h', type: 'hours', target: 6 }, { id: 's', type: 'strength', target: 2 }] }), P = E.plan(w), on = P.days.filter(d => d.strength);
  assert.ok(on.length >= 1 && on.length <= 2);
  for (const d of on) {
    const next = P.days[d.i + 1]; assert.ok(!next || !E.KINDS[next.kind].hard && next.kind !== 'long');
    const a = d.strength.start, b = a + d.strength.min; for (const e of w.days[d.i].events) assert.ok(b <= e.start || a >= e.end); if (d.start != null) assert.ok(b <= d.start || a >= d.start + d.min);
  }
  const P2 = E.plan({ ...w, skips: Object.fromEntries(on.map(d => [d.date, true])) }); assert.ok(on.every(d => !P2.days[d.i].strength));
  assert.deepEqual(kinds(P), kinds(E.plan({ ...w, goals: w.goals.slice(0, 1) }))); // the riding doesn't move for it
});
test('the call for today matches the plan', () => {
  const low = week({ check: { sleep: 4, hrv: 'low', legs: 'heavy' } }); assert.notEqual(E.verdict(low, E.plan(low)).call, 'push'); assert.match(E.verdict(low, E.plan(low)).text, /recovery is low/);
  const w = week({ today: 7 }); assert.equal(E.verdict(w, E.plan(w)), null);
});

test('a taper cuts the hours by 41 to 60% and keeps the hard sessions', () => {
  const g = [{ id: 'e', type: 'event', name: 'Fondo', date: '2027-05-16' }, { id: 'h', type: 'hours', target: 8 }], last = E.season(g, '2027-01-19').weeks.slice(-2);
  for (const w of last) assert.ok(1 - w.share >= .41 && 1 - w.share <= .6, w.monday);
  const dates = Array.from({ length: 7 }, (_, i) => E.addDays('2027-05-03', i)), P = E.plan(week({ goals: g, monday: dates[0], dates, today: -1 }));
  assert.equal(P.days.filter(d => E.KINDS[d.kind]?.hard).length, 2);
});
test('the long ride grows from what was ridden lately, not straight to the goal', () => {
  const goals = [{ id: 'l', type: 'long', target: 4 }, { id: 'h', type: 'hours', target: 8 }], at = longest => E.brief(week({ goals, longest })).longMin;
  assert.deepEqual([undefined, null, 30, 90, 120, 180, 240, 400].map(at), [240, 240, 90, 105, 135, 195, 240, 240]);
  const w = week({ goals, longest: 120, today: -1 }), P = E.plan(w), i = P.days.findIndex(d => d.kind === 'long');
  assert.equal(P.days[i].min, 135); assert.match(E.reasons(w, P, i).map(r => r[1]).join(' '), /longest in the last 30 days was 2 h, .*not straight to 4 h/);
  const open = week({ goals, today: -1 }), Q = E.plan(open); assert.doesNotMatch(E.reasons(open, Q, Q.days.findIndex(d => d.kind === 'long')).map(r => r[1]).join(' '), /last 30 days/);
});
test('how the legs feel counts most in the recovery score', () => {
  const score = check => E.readiness(week({ check: { sleep: 8, hrv: 'balanced', legs: 'fresh', ...check } }));
  assert.ok(score({ legs: 'heavy' }) < score({ hrv: 'low' }));
});
test('every reason with research behind it has an entry on the Science page', () => {
  const ids = TOPICS.map(t => t.id), used = new Set(), ev = [{ id: 'e', type: 'event', name: 'Fondo', date: '2027-05-16' }];
  assert.equal(new Set(ids).size, ids.length);
  for (const goals of [week().goals, [{ id: 'h', type: 'hours', target: 9 }, { id: 's', type: 'strength', target: 2 }], ev, [{ ...ev[0], date: '2027-01-23' }], [{ ...ev[0], date: '2027-01-27' }]]) for (const check of [null, { sleep: 4.5, hrv: 'low', legs: 'heavy' }]) {
    const w = week({ goals, check }), P = E.plan(w); P.days.forEach((_, i) => E.reasons(w, P, i).forEach(r => { if (r[2]) used.add(r[2]); }));
  }
  for (const id of used) assert.ok(ids.includes(id), id);
  assert.ok(used.size >= 8, [...used].join());
  for (const t of TOPICS) {
    assert.ok(LEVELS[t.level] && t.does && t.unsure, t.id); assert.ok(t.level === 'ours' || t.sources.length && t.found, t.id);
    for (const s of t.sources) assert.match(s.url, /^https:\/\/doi\.org\/10\.\d{4,}\/\S+$/);
  }
});

test('the day before an event is never hard, even when the event is on a Monday', () => {
  const fresh = { sleep: 9, hrv: 'balanced', legs: 'fresh' }, big = { id: 'h', type: 'hours', target: 10 };
  for (const [date, today] of [['2027-01-20', 1], ['2027-01-25', 6], ['2027-01-25', 1]]) {
    const w = week({ goals: [{ id: 'e', type: 'event', name: 'Race', date }, big, { id: 's', type: 'strength', target: 3 }], check: fresh, today }), P = E.plan(w), d = P.days[E.daysBetween(w.dates[0], date) - 1];
    assert.ok(d.min <= 60 && !E.KINDS[d.kind].hard && !d.strength, `${date} from ${today}: ${d.kind}`);
  }
});
test('a taper never adds hard sessions', () => {
  for (const target of [3, 5, 6, 8, 12]) {
    const want = monday => E.brief(week({ goals: [{ id: 'e', type: 'event', name: 'Fondo', date: '2027-05-16' }, { id: 'h', type: 'hours', target }], monday, dates: Array.from({ length: 7 }, (_, i) => E.addDays(monday, i)), today: -1 })).want;
    assert.ok(want('2027-05-03') <= want('2027-04-26'), target); assert.ok(want('2027-05-10') <= want('2027-05-03'), target);
  }
});
test('a short night holds hard work back however fresh the legs are', () => {
  assert.equal(E.readiness(week({ check: { sleep: 5.5, hrv: 'balanced', legs: 'fresh' } })), 64);
});

test('every session has steps that can be followed with or without a power meter', () => {
  for (const kind of Object.keys(E.KINDS)) for (const min of [20, 40, 65, 180]) {
    const seg = E.segments(kind, kind === 'rest' ? 0 : min), all = E.steps({ ftp: 240, maxHr: 190 }, kind, kind === 'rest' ? 0 : min), none = E.steps({}, kind, kind === 'rest' ? 0 : min);
    assert.deepEqual(all.map(s => s.min), seg.map(s => s[0]));
    for (const s of all) assert.ok(s.watts[0] < s.watts[1] && s.aim.power.endsWith(' W') && (!s.hr || s.hr[0] < s.hr[1] && s.hr[1] <= 190) && s.effort >= 2 && s.effort <= 9, kind);
    for (const s of none) assert.ok(s.watts === null && s.hr === null && s.aim.hr === null && s.aim.effort, kind);
  }
  assert.deepEqual(E.steps({}, 'threshold', 65).filter(s => s.part === 'work').map(s => s.name), ['Hard 1 of 4', 'Hard 2 of 4', 'Hard 3 of 4', 'Hard 4 of 4']);
  assert.deepEqual([E.ways({}), E.ways({ power: true, maxHr: 180 }), E.wayFor({ maxHr: 180 }, 'power')], [['effort'], ['power', 'hr', 'effort'], 'hr']);
  assert.match(E.target({ maxHr: 190 }, 'threshold', 65), /8 out of 10 effort, about 163 to 177 bpm/);
});
test('the connection lines name the input that really changed today', () => {
  const lines = over => { const w = week(over); return E.links(w, E.plan(w)); }, turned = over => lines(over).filter(l => l.turned).map(l => l.id);
  const free = { days: week().days.map((d, i) => i === 1 ? { ...d, events: [], forecast: true } : d) };
  assert.deepEqual(lines(free).map(l => [l.id, l.text, l.turned]), [['calendar', 'Nothing booked', false], ['sleep', '7.5 hours', false], ['hrv', 'Normal', false], ['legs', 'Normal', false], ['weather', 'No heavy rain', false]]);
  assert.deepEqual(turned({ ...free, check: { sleep: 4, hrv: 'balanced', legs: 'ok' } }), ['sleep']);
  assert.deepEqual(turned({ ...free, check: { sleep: 7.5, hrv: 'balanced', legs: 'heavy' } }), ['legs']);
  assert.ok(turned({ ...free, check: { sleep: 3, hrv: 'low', legs: 'heavy' } }).length, 'several at once still name at least one');
  assert.deepEqual(turned({ days: week().days.map((d, i) => i === 1 ? { ...d, events: [{ title: 'Trip', start: 0, end: 1440 }] } : d) }), ['calendar']);
  assert.ok(!lines({ check: null }).some(l => ['sleep', 'hrv', 'legs', 'weather'].includes(l.id)), 'nothing is shown that isn’t known');
});
test('there are no connection lines when the day is not the plan’s to choose', () => {
  for (const over of [{ today: -1 }, { today: 7 }, { locks: { '2027-01-19': { kind: 'endurance', min: 60 } } }]) { const w = week(over); assert.equal(E.links(w, E.plan(w)), null); }
});

// ---- Weather by the hour, riding indoors and getting to work
const hours = f => Array.from({ length: 24 }, (_, h) => ({ mm: 0, temp: 8, gust: 20, code: 3, ...f(h) }));
const sky = (w, i, f) => { w.days[i].sky = E.skyOf(hours(f), w.profile); w.days[i].forecast = true; return w; };
test('a ride goes in the dry part of the day', () => {
  const w = sky(week(), 6, h => h < 11 ? { mm: 2 } : {}); w.days[6].events = [];
  const p = E.place(w, 6, 'endurance', 90); assert.ok(p.start >= 660); assert.equal(p.inside, false);
  w.locks = { [w.dates[6]]: { kind: 'endurance', min: 90 } };
  assert.match(E.reasons(w, E.plan(w), 6).find(r => r[0] === 'Weather')[1], /Rain is forecast from 06:00 to 11:00. This fits around it/);
});
test('how much rain is too much is up to the rider', () => {
  const at = wet => E.skyOf(hours(() => ({ mm: .3 })), { wet })[9];
  assert.deepEqual([at('none'), at('light'), at('any'), at(undefined)], ['rain', '', '', '']);
  assert.equal(E.skyOf(hours(() => ({ temp: 0, mm: 5 })), { wet: 'any' })[9], 'ice'); assert.equal(E.skyOf(null, {}), null);
});
test('nobody without a trainer is planned onto ice', () => {
  const w = week({ profile: { ...week().profile, trainer: false } }); for (const i of [1, 2, 3, 4, 5, 6]) sky(w, i, () => ({ temp: -3 }));
  const P = E.plan(w); assert.ok(P.days.slice(1).every(d => d.kind === 'rest'), kinds(P).join());
  assert.match(E.reasons(w, P, 5).find(r => r[0] === 'Weather')[1], /haven’t said you can ride indoors/);
});
test('indoor rides stop at the longest the rider wants', () => {
  const w = week(); for (const i of [1, 2, 3, 4, 5, 6]) sky(w, i, () => ({ mm: 3 }));
  const long = p => E.plan({ ...w, profile: { ...w.profile, ...p } }).days.find(d => d.kind === 'long');
  assert.equal(long({}).min, 120); assert.ok(long({}).cut > 120); assert.ok(long({ indoorMax: 300 }).min > 120); assert.equal(long({ indoorMax: 60 }), undefined);
  const always = E.plan({ ...week(), profile: { ...week().profile, indoors: true } }); assert.ok(always.days.filter(d => d.start != null).every(d => d.inside));
});
const commuter = (more = {}, over = {}) => { const w = week({ profile: { ...week().profile, travel: 30, ...more }, ...over }); w.days.forEach(d => d.events.forEach(e => { e.away = true; })); return w; };
test('travel time is kept free around anything away from home', () => {
  const w = commuter(), P = E.plan(w); assert.deepEqual(E.trips(w, 1).map(l => [l.home, l.start, l.end]), [[false, 510, 540], [true, 900, 930]]);
  for (const d of P.days) if (d.start != null) for (const l of E.trips(w, d.i)) assert.ok(d.start + d.min <= l.start - 30 || d.start >= l.end + 30, d.date);
  assert.equal(E.trips(w, 4).length, 4, 'a long gap means going home in between'); assert.equal(P.days.some(d => d.commute), false);
  assert.ok(E.links(w, P) === null || E.links(w, P).some(l => l.id === 'travel' && l.text === 'Home at 15:30'));
});
test('cycling there counts towards the week, and not in bad weather', () => {
  const all = P => P.days.reduce((a, d) => a + (d.past ? 0 : d.min), 0);
  const a = commuter(), b = commuter({ cycleIn: true }), A = E.plan(a), B = E.plan(b);
  assert.equal(B.days[2].commute, 120, 'home for three hours in between'); assert.ok(all(B) < all(A)); assert.equal(B.days[3].commute, undefined, 'it rains that day');
  assert.ok(E.around(b, B).travel.includes('leaving out 1 day'));
  const quiet = silent => E.around({ ...b, silent, profile: { ...b.profile, lat: 53.8, lon: -1.5 }, days: b.days.map(d => ({ ...d, forecast: false })) }, B).town;
  assert.match(quiet(true), /isn’t answering/); assert.match(quiet(false), /no forecast/); // a refusal isn't the same as days too far ahead
});
test('a recorded ride to work doesn’t replace the day’s session', () => {
  const w = commuter({ cycleIn: true }, { now: 600 }); w.days[1].done = [{ min: 31, bike: true, hard: false }];
  const d = E.plan(w).days[1]; assert.ok(!d.past); assert.equal(d.commute, 61, 'the ride there as recorded, and the ride home still to come');
  w.days[1].done = [{ min: 90, bike: true, hard: false }]; assert.ok(E.plan(w).days[1].past);
});
test('a long ride shortened to fit outside says so', () => {
  const w = week(); w.days.forEach((d, i) => { d.events = [{ title: 'Busy', start: 0, end: i === 5 ? 780 : 1440 }]; }); Object.assign(w.days[5], { rain: false, dusk: 960 });
  const d = E.plan(w).days[5]; assert.equal(d.kind, 'long'); assert.ok(d.cut && !d.inside);
  assert.match(E.reasons(w, E.plan(w), 5).find(r => r[0] === 'Goal')[1], /so that it fits outside/);
});

const quiet = (level, over = {}) => { const w = week({ today: 0, now: 390, check: null, load: null, longest: null, goals: [{ id: 'a', type: 'hours', target: 10 }, { id: 'c', type: 'rest', target: 1 }], ...over }); w.days.forEach(d => { d.events = []; d.done = []; d.rain = false; }); w.profile = { ...w.profile, level, levelFrom: '2027-01-18' }; return w; };
const later = (w, n) => ({ ...w, today: -1, monday: E.addDays(w.dates[0], 7 * n), dates: w.dates.map(d => E.addDays(d, 7 * n)) });
test('someone new starts with short easy rides, and builds up to the hours asked for', () => {
  const total = P => P.days.reduce((a, d) => a + d.min, 0), hard = P => P.days.filter(d => E.KINDS[d.kind].hard).length, w = quiet('new'), P = E.plan(w);
  assert.ok(total(P) <= 100, total(P)); assert.equal(hard(P), 0); assert.ok(P.days.every(d => d.min <= 45));
  const ride = P.days.findIndex(d => d.min); assert.ok(E.reasons(w, P, ride).some(r => r[2] === 'start'));
  assert.match(E.progress(w, P, w.goals[0]), /building up to 10/);
  let last = 0; for (const n of [1, 3, 5, 9, 14, 20]) { const t = total(E.plan(later(w, n))); assert.ok(t >= last - 30, `week ${n}`); last = t; }
  assert.ok(last >= 540 && last <= 660, last); assert.equal(hard(E.plan(later(w, 3))), 0); assert.equal(hard(E.plan(later(w, 5))), 1); assert.equal(hard(E.plan(later(w, 14))), 2);
});
test('what was really ridden moves a new rider on faster', () => {
  assert.equal(E.buildUp({ level: 'new', levelFrom: '2027-01-18' }, '2027-01-18').most, 90);
  assert.equal(E.buildUp({ level: 'new', levelFrom: '2027-01-18' }, '2027-01-18', 300).most, 330);
});
test('riders who ride a lot, or haven’t said, get their full hours at once', () => {
  for (const level of ['lots', null, undefined, 'constructor']) { const w = quiet(level); assert.equal(E.brief(w).target, 600); assert.equal(E.brief(w).building, null); }
});
test('the season builds up too', () => {
  const goals = [{ type: 'hours', target: 8 }, { type: 'event', name: 'Fondo', date: '2027-06-13' }], full = E.season(goals, '2027-01-18').weeks, up = E.season(goals, '2027-01-18', { level: 'some', levelFrom: '2027-01-18' }).weeks;
  assert.ok(up[0].hours < 3 && up[0].hours < full[0].hours); assert.equal(up.at(-3).hours, full.at(-3).hours);
});
test('getting stronger works without an FTP', () => {
  const w = week({ goals: [{ id: 'a', type: 'ftp', target: null }, { id: 'b', type: 'hours', target: 7 }] }), P = E.plan(w), hard = P.days.filter(d => E.KINDS[d.kind]?.hard);
  assert.ok(hard.length && hard.every(d => ['threshold', 'sweetspot'].includes(d.kind)));
  assert.doesNotMatch(JSON.stringify(P.days.map((_, i) => E.reasons(w, P, i))) + E.goalText(w.goals[0]), /null|undefined/);
});

test('a commitment on one evening leaves the other days alone where the hours still add up', () => {
  const free = week({ check: null, days: week().days.map(d => ({ ...d, events: [], rain: false, dusk: 1200 })), profile: { ...week().profile, earliest: 960, prefer: 'evening' }, goals: [{ id: 'b', type: 'hours', target: 6 }] }), A = E.plan(free), day = d => `${d.kind} ${d.min}`;
  for (const d of A.days.filter(d => d.start != null && !d.past)) {
    const w = { ...free, settled: E.settle(A), days: free.days.map((x, i) => i === d.i ? { ...x, events: [{ id: 'n', title: 'New', start: 930, end: 1290 }] } : x) }, B = E.plan(w); fits(w, B);
    assert.ok(B.days.filter((x, i) => i !== d.i && day(x) !== day(A.days[i])).length <= 1, d.kind);
    assert.ok(B.days.filter(x => x.kind !== 'rest').length); assert.equal(E.diff(B, E.plan({ ...w, settled: E.settle(B) })).length, 0); // and it stays there
  }
  assert.deepEqual(Object.keys(E.settle(E.plan({ ...free, locks: { [free.dates[4]]: { kind: 'long', min: 120 } } }))).includes(free.dates[4]), false);
});

// ---- Short days, key rides and easy days
const fiveHours = [{ id: 'f', type: 'ftp' }, { id: 'h', type: 'hours', target: 7 }, { id: 'r', type: 'rest', target: 1 }];
const shortDays = profile => { // about 45 minutes free on a weekday
  const w = week({ today: -1, check: null, goals: fiveHours, longest: 150 });
  return { ...w, profile: { ...w.profile, dark: true, trainer: true, ...profile }, days: w.days.map((d, i) => ({ ...d, events: i < 5 ? [{ title: 'Work', start: 0, end: 420 }, { title: 'Work', start: 525, end: 1440 }] : [] })) };
};
test('a hard session is cut to fit a short gap, with the efforts as hard as before', () => {
  const w = shortDays({}), P = E.plan(w), cut = P.days.filter(d => d.short);
  assert.ok(cut.length, P.days.map(E.label).join());
  for (const d of cut) {
    assert.ok(E.KINDS[d.kind].hard && d.min === 45 && d.start === 450 && d.short.why === 'gap', E.label(d));
    const top = m => Math.max(...E.segments(d.kind, m).map(s => s[1])); assert.equal(top(45), top(E.KINDS[d.kind].min));
    assert.match(E.reasons(w, P, d.i).find(r => r[0] === 'Length')[1], /^45 min and not .* calendar/);
  }
  assert.match(E.around(w, P).weekday, /shortened to fit/);
});
test('no weekday ride is longer than the rider wants, and a day with room keeps the whole session', () => {
  const open = p => { const w = shortDays(p); return { ...w, days: w.days.map(d => ({ ...d, events: [] })) }; };
  for (const weekdayMax of [45, 60, 90]) { const P = E.plan(open({ weekdayMax })); assert.ok(P.days.slice(0, 5).every(d => d.min <= weekdayMax && d.kind !== 'long'), P.days.map(E.label).join()); assert.ok(P.days.some(d => d.i > 4 && d.kind === 'long')); }
  assert.ok(E.plan(open({ weekdayMax: 45 })).days.some(d => d.short?.why === 'weekday'));
  assert.ok(E.plan(open({})).days.every(d => !d.short));
});
test('every hard session still has hard efforts at its shortest', () => {
  for (const [kind, K] of Object.entries(E.KINDS)) if (K.hard) for (let m = E.SHORTEST; m <= K.min; m += 5) { const s = E.segments(kind, m); assert.ok(s.filter(x => x[1] > 80).length >= 2, `${kind} ${m}`); assert.equal(s.reduce((a, x) => a + x[0], 0), m); }
});
test('the week says which rides matter most and which to leave out first', () => {
  const w = shortDays({}), P = E.plan(w), p = E.priorities(w, P), at = date => P.days.find(d => d.date === date);
  assert.ok(p.key.every(date => E.KINDS[at(date).kind].hard || at(date).kind === 'long')); assert.ok(!E.KINDS[at(p.first).kind].hard && at(p.first).kind !== 'long');
  assert.match(p.text, /matter most this week\. If you run out of time, leave out /);
  const all = d => ({ kind: 'recovery', min: 40, i: d, date: w.dates[d] });
  assert.equal(E.priorities(w, { days: [all(0), all(1)] }), null, 'nothing to say in a week of easy rides');
  assert.equal(E.priorities(w, { days: [{ ...all(0), locked: true }, { ...all(1), kind: 'vo2' }] }), null, 'a ride the rider fixed is never the one to leave out');
});
test('an easy day says what it is easy for', () => {
  const w = shortDays({}), P = E.plan(w), easy = P.days.filter(d => d.kind === 'endurance' || d.kind === 'recovery');
  assert.ok(easy.length); for (const d of easy) assert.match(E.reasons(w, P, d.i).find(r => r[0] === 'Why easy')[1], /full sentences/);
  const day = (i, kind) => ({ i, kind, min: kind === 'rest' ? 0 : 60, date: w.dates[i], start: 450 }), why = (...k) => E.reasons(w, { ...P, days: k.map((x, i) => day(i, x)) }, 1).find(r => r[0] === 'Why easy')[1];
  assert.match(why('rest', 'endurance', 'vo2'), /tomorrow’s short hard efforts/); assert.match(why('rest', 'endurance', 'rest', 'long'), /Thursday’s long ride/); assert.match(why('climb', 'recovery', 'rest'), /day after your climbing repeats/);
});
