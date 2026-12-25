// The planning rules. Pure functions: no storage, network or page code.
//
// Everything is worked out from a `week` object, so the data behind it can come from
// anywhere (Garmin, a file import, another service) without changing the rules:
//   { dates[7], today: index or -1 (future week) or 7 (past week), now: minutes,
//     check: {sleep,hrv,legs}|null, load: 'light'|'usual'|'heavy'|null, longest: minutes of the longest ride in the last 30 days, or null,
//     settled: {date: {kind, min}} the rider has already seen and is asked to keep where it still fits, or null,
//     recent: minutes ridden in the fullest of the last four weeks, or null,
//     profile, goals[], locks{date}, days[7]: {events[], done[], rain, ice, sky[24]|null, dawn, dusk} }
//   An event with `away` needs travelling to. `sky` says what is wrong with riding outside in each hour, or '' when nothing is.
// The evidence behind each rule, and which parts are our own judgement, is in science.js. Change the two together.
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const GAP = 30; // minutes kept free on each side of a commitment
export const KINDS = {
  rest: { name: 'Rest day', min: 0 },
  recovery: { name: 'Recovery spin', min: 40 },
  endurance: { name: 'Endurance ride', min: 75 },
  sweetspot: { name: 'Sweet spot', min: 65, hard: true },
  threshold: { name: 'Threshold', min: 65, hard: true },
  vo2: { name: 'Short hard efforts', min: 55, hard: true },
  climb: { name: 'Climbing repeats', min: 75, hard: true },
  long: { name: 'Long ride', min: 180 },
  event: { name: 'Event day', min: 240, fixed: true }, // placed by an event goal, never picked by hand
};
export const INDOOR_MAX = 120; // the longest a ride is planned for indoors, until the rider says otherwise
export const SHORTEST = 45; // the shortest a hard session or an endurance ride is cut to when there isn't time for all of it
export const GOAL_LIMITS = { hours: [1, 25], ftp: [80, 500], rest: [0, 5], long: [1, 8], strength: [1, 3] };

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.round(m % 60)).padStart(2, '0');
export const toMin = t => { const m = /^(\d{1,2}):(\d\d)$/.exec(t || ''); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
export const dur = m => m < 60 ? Math.round(m) + ' min' : Math.floor(m / 60) + ' h' + (Math.round(m % 60) ? ' ' + Math.round(m % 60) + ' min' : '');
// How the plan remembers which events are away from home: a number made from the title, so no title is left behind when a calendar is removed.
export const titleKey = t => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of String(t ?? '').trim().toLowerCase()) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return 't' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};
export const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Dates travel as YYYY-MM-DD in the rider's own time zone.
export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseDate = s => {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || '');
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return iso(d) === s ? d : null;
};
export const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
export const mondayOf = s => addDays(s, -((parseDate(s).getDay() + 6) % 7));

// Recovery out of 100, from whatever is known this morning. Null when nothing is known.
// The weights are our own. How the legs feel counts most, because studies find it follows training more closely than body measurements do.
export function readiness(week) {
  const c = week.check;
  if (!c) return null;
  const parts = [];
  if (c.sleep != null) parts.push([35, clamp((c.sleep - 4.5) / 3.5, 0, 1)]);
  if (c.hrv) parts.push([25, { low: .15, unbalanced: .5, balanced: .9 }[c.hrv]]);
  if (c.legs) parts.push([40, { heavy: .15, ok: .7, fresh: 1 }[c.legs]]);
  if (!parts.length) return null;
  const total = parts.reduce((a, p) => a + p[0], 0);
  const score = parts.reduce((a, p) => a + p[0] * p[1], 0) / total * 100;
  return Math.round(clamp(score + ({ light: 4, heavy: -12 }[week.load] ?? 0), 0, c.sleep != null && c.sleep < 6 ? 64 : 100)); // a short night always holds hard work back
}

// ---- Weather. Limits are our own judgement: rain counts from .5 mm an hour, or .2 when the rider only wants dry roads.
const RAIN = { none: .2, light: .5, any: Infinity };
export function skyOf(hours, profile) { // hours: [{ mm, temp, gust, code }], for the hour that starts then
  return hours?.map(({ mm, temp, gust, code }) => code >= 95 ? 'storm' : [56, 57, 66, 67].includes(code) || temp != null && temp <= 1 ? 'ice' : [71, 73, 75, 77, 85, 86].includes(code) ? 'snow' : gust >= 60 ? 'wind' : mm >= RAIN[profile.wet ?? 'light'] ? 'rain' : '') ?? null;
}
const WORST = ['storm', 'ice', 'snow', 'wind', 'rain'];
function skyAt(week, i, from, to) {
  const { sky, rain, ice } = week.days[i];
  if (!sky) return ice ? 'ice' : rain && week.profile.wet !== 'any' ? 'rain' : '';
  const here = sky.slice(Math.floor(from / 60), Math.ceil(to / 60));
  return WORST.find(k => here.includes(k)) ?? '';
}
// The weather that gets in the way on a day, between 06:00 and 22:00: { kind, when }, or null.
function skyOver(week, i, kind = skyAt(week, i, 360, 1320)) {
  const { sky } = week.days[i];
  if (!kind) return null;
  if (!sky) return { kind, when: '' };
  const hit = sky.map((k, h) => k === kind && h >= 6 && h < 22 ? h : -1).filter(h => h >= 0), a = hit[0], z = hit.at(-1) + 1;
  return { kind, when: hit.length >= 12 ? ' for most of the day' : hit.length === z - a ? ` from ${hm(a * 60)} to ${hm(z * 60)}` : ' on and off' };
}
const skyLine = ({ kind, when }) => ({ storm: 'Thunderstorms are forecast', ice: 'It could be icy', snow: 'Snow is forecast', wind: 'Strong gusts are forecast', rain: 'Rain is forecast' })[kind] + when;
const SKY = { storm: 'Thunderstorms', ice: 'Could be icy', snow: 'Snow', wind: 'Strong gusts', rain: 'Rain' };

// ---- Getting to work or university and back. One trip covers everything that is close together,
// and with two hours or more at home in between it is two trips.
export function trips(week, i) {
  const t = week.profile.travel, out = [];
  if (!t) return out;
  for (const e of week.days[i].events.filter(e => e.away && !e.allDay).sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && e.start - last.to < 2 * t + 120) last.to = Math.max(last.to, e.end); else out.push({ from: e.start, to: e.end });
  }
  return out.flatMap(({ from, to }) => {
    const legs = [from > 0 && { home: false, start: Math.max(0, from - t), end: from }, to < 1440 && { home: true, start: to, end: Math.min(1440, to + t) }].filter(Boolean);
    const bad = week.profile.cycleIn && legs.map(l => skyAt(week, i, l.start, l.end)).find(Boolean) || ''; // bad weather one way rules out the bike both ways
    return legs.map(l => ({ ...l, ride: !!week.profile.cycleIn && !bad, bad }));
  });
}
// A recorded ride that looks like the way there or back, so it doesn't stand in for the day's session.
const isCommute = (week, i, r) => { const { travel: t, cycleIn } = week.profile; return !!(cycleIn && t && r.bike && !r.hard && r.min >= t * .5 && r.min <= t * 1.6 + 5 && trips(week, i).length); };
const ownRides = (week, i) => week.days[i].done.filter(r => r.bike && !isCommute(week, i, r));
const toCome = (week, i) => trips(week, i).filter(l => l.ride && (i > week.today || l.start >= week.now)).reduce((a, l) => a + l.end - l.start, 0);
export const isOff = d => !d.min || !!d.off;

function windows(week, i) {
  const p = week.profile;
  let at = i === week.today ? Math.max(p.earliest, week.now + GAP) : p.earliest;
  const out = [];
  for (const e of [...week.days[i].events, ...trips(week, i)].sort((a, b) => a.start - b.start)) {
    if (e.start - GAP > at) out.push([at, Math.min(e.start - GAP, p.latest)]);
    at = Math.max(at, e.end + GAP);
  }
  if (p.latest > at) out.push([at, p.latest]);
  return out;
}

// The best free start time for a session, or null when it does not fit.
export function place(week, i, kind, min, wanted) {
  if (!min) return { start: null, inside: false, light: true, q: 0 };
  const { dawn, dusk } = week.days[i], { prefer: pref, trainer, dark } = week.profile, always = trainer && week.profile.indoors;
  let best = null;
  for (const [a, b] of windows(week, i)) {
    for (let t = Math.ceil(a / 15) * 15; t + min <= b; t += 15) {
      if (wanted != null && t !== wanted) continue;
      const light = t >= dawn && t + min <= dusk, bad = skyAt(week, i, t, t + min), out = (light || dark) && !bad;
      let q = -t / 400;
      if (pref === 'evening' && t < 960) q -= 4;
      if (pref === 'morning' && t > 720) q -= 4;
      if (t < 450) q -= 5;
      if (t + min > 1230) q -= 5;
      if (always) q -= kind === 'long' ? 4 : 0;
      else if (!out) q -= !trainer && bad && bad !== 'rain' ? 200 : kind === 'long' ? 20 : KINDS[kind].hard && (trainer || !bad) ? 1 : 5; // nobody without a trainer is sent out on ice
      if (!best || q > best.q) best = { start: t, q, light, bad, inside: always || !out && trainer };
    }
  }
  return best;
}

// Where a week sits on the way to an event, counting back from the event's own week.
// Every fourth week is easier, so tiredness has time to clear. The last two weeks cut the hours by about half and keep the hard sessions.
export const PHASES = { base: 'Base', build: 'Build', peak: 'Peak', taper: 'Taper' };
export function phaseOf(monday, eventDate) {
  const left = Math.round(daysBetween(monday, mondayOf(eventDate)) / 7);
  if (left < 0) return null;
  const phase = left <= 1 ? 'taper' : left <= 3 ? 'peak' : left <= 9 ? 'build' : 'base', easy = left >= 4 && left % 4 === 1;
  return { left, phase, easy, share: easy ? .65 : left === 0 ? .45 : { taper: .55, peak: .95, build: 1, base: .85 }[phase] };
}
export const nextEvent = (goals, from) => goals.filter(g => g.type === 'event' && parseDate(g.date) && g.date >= from).sort((a, b) => a.date < b.date ? -1 : 1)[0] ?? null;
export function season(goals, today, profile = {}, recent = null) {
  const e = nextEvent(goals, today);
  if (!e) return null;
  const hours = goals.find(g => g.type === 'hours')?.target ?? 5, weeks = [];
  for (let m = mondayOf(today); m <= e.date && weeks.length < 40; m = addDays(m, 7)) { const p = phaseOf(m, e.date), up = buildUp(profile, m, recent); weeks.push({ monday: m, ...p, hours: +(Math.min(hours, up ? up.most / 60 : hours) * p.share).toFixed(1) }); }
  return { name: e.name, date: e.date, weeks };
}

// How long the next long ride may be: a quarter of an hour, or a tenth, more than the longest lately.
const further = longest => Math.floor((longest + Math.max(15, longest * .1)) / 15) * 15;
export const nextLong = longest => longest == null ? Infinity : Math.max(90, further(longest));

// Where the plan starts, from how much the rider said they ride now, in minutes. A week then grows by half an hour, or a tenth.
// `ride` is the longest ordinary ride in the first week, `calm` how many weeks have nothing hard, and `one` until when there is at most one hard session.
// Anyone who rides six hours or more, or hasn't said, gets their full hours from the start.
export const LEVELS = { new: { start: 90, ride: 45, calm: 4, one: 8 }, some: { start: 120, ride: 60, calm: 2, one: 6 }, often: { start: 240, ride: 90, calm: 0, one: 4 }, lots: null };
export function buildUp(profile, monday, recent = null) {
  const L = Object.hasOwn(LEVELS, profile.level ?? '') && LEVELS[profile.level];
  if (!L || !parseDate(profile.levelFrom)) return null;
  const weeks = Math.max(0, Math.round(daysBetween(mondayOf(profile.levelFrom), monday) / 7)), more = m => m + Math.max(30, m * .1);
  let most = L.start;
  for (let i = 0; i < Math.min(weeks, 60); i++) most = more(most);
  if (recent) most = Math.max(most, more(recent)); // what was really ridden counts for more than the first answer
  return { weeks, most: Math.round(most / 15) * 15, ride: L.ride + 15 * weeks, hard: weeks < L.calm ? 0 : weeks < L.one ? 1 : 2 };
}

// What the goals ask of this week. The highest goal in the list wins.
export function brief(week) {
  const goals = week.goals, find = t => goals.find(g => g.type === t);
  const lead = goals.find(g => ['ftp', 'event', 'long', 'hours'].includes(g.type)) ?? null;
  const from = clamp(week.today, 0, 7), left = 7 - from;
  const next = nextEvent(goals, week.dates[Math.min(from, 6)]), toNext = next ? daysBetween(week.dates[Math.min(from, 6)], next.date) : null;
  const phase = next ? phaseOf(week.dates[0], next.date) : null, taper = phase?.phase === 'taper', here = next ? week.dates.indexOf(next.date) : -1;
  const done = week.days.flatMap(d => d.done).filter(r => r.bike);
  const doneMin = done.reduce((a, r) => a + r.min, 0), doneHard = done.filter(r => r.hard).length;

  const asked = (find('hours')?.target ?? 5) * 60, up = buildUp(week.profile, week.dates[0], week.recent), usual = Math.min(asked, up?.most ?? asked);
  let target = usual;
  if (phase) target = target * phase.share + (here >= from ? next.minutes ?? KINDS.event.min : 0);
  const r = week.today >= 0 && week.today < 7 ? readiness(week) : null;
  if (r != null && r < 45) target = Math.max(60, target - 60);
  // Missed rides are not crammed into the days that are left.
  const total = doneMin + clamp(target - doneMin, 0, target * left / 7 * 1.4);
  const size = taper ? usual * .95 : target; // a taper cuts the hours, not the hard sessions, so it counts them as the peak weeks do
  let want = size >= 360 ? 2 : size >= 180 ? 1 : 0;
  if (r != null && r < 45 || phase?.left === 0 || phase?.easy) want = Math.min(want, 1);
  if (up) want = Math.min(want, up.hard);
  want = clamp(want - doneHard, 0, Math.ceil(left / 3));
  const longGoal = find('long')?.target;
  const longAim = Math.round(clamp(longGoal ? longGoal * 60 : target * .4, 90, 300) / 15) * 15, ride = up ? Math.max(up.ride, further(week.longest ?? 0)) : Infinity, longMin = Math.min(longAim, nextLong(week.longest), Math.max(90, ride));
  const keys = lead?.type === 'ftp' ? ['threshold', 'sweetspot'] : lead?.type === 'event' && phase ? { base: ['sweetspot', next.flat ? 'threshold' : 'climb'], build: [next.flat ? 'sweetspot' : 'climb', 'threshold'], peak: ['vo2', next.flat ? 'threshold' : 'climb'], taper: ['vo2', 'sweetspot'] }[phase.phase] : ['sweetspot', 'vo2'];
  return {
    lead, next, toNext, phase, taper, here, r, target, total, doneMin, want, keys, longMin, longAim, from, ride, building: usual < asked && target < asked && !taper ? asked : null,
    wantLong: !taper && ride >= 90 && target >= 240 && !done.some(x => x.min >= longMin * .8),
    rest: find('rest')?.target ?? 1,
  };
}

// Where a session goes when it would be indoors for longer than the rider wants: a shorter one, which may even fit outside.
function fit(week, i, kind, min) {
  const p = place(week, i, kind, min), most = week.profile.indoorMax ?? INDOOR_MAX;
  if (!p?.inside || min <= most) return p && { ...p, min };
  if (kind === 'long' && most < 90) return null;
  return { ...place(week, i, kind, most), min: most, cut: min };
}

// The same for a day that is short of time: no longer than the rider has said for a weekday, and a hard session or an hour's ride gives up minutes before it is dropped.
function squeeze(week, i, kind, ask) {
  const most = i < 5 && week.profile.weekdayMax || Infinity, full = Math.min(ask, most);
  if (kind === 'long' && full < ask) return null;
  let p = fit(week, i, kind, full), min = full;
  if (KINDS[kind].hard || kind === 'endurance' && full <= 60) while (!p && min - 5 >= SHORTEST) p = fit(week, i, kind, min -= 5);
  if (!p || p.cut || p.min >= ask || !KINDS[kind].hard) return p;
  return { ...p, short: { from: ask, why: p.min < full ? 'gap' : 'weekday' }, lost: full - p.min };
}

// A commitment that lands on one ride shouldn't shuffle the days around it, so what the rider had already seen gets a small head start.
// It is worth less than any rule about tiredness, weather, rest or how hard sessions are spaced.
const KEEP = 5;
export const settle = P => Object.fromEntries(P.days.filter(d => !d.past && !d.locked && !KINDS[d.kind].fixed).map(d => [d.date, { kind: d.kind, min: d.min }]));

const eve = (b, date) => b.next?.date === addDays(date, 1); // also when the event is on the Monday after

// Tries every sensible week and keeps the best scoring one. A week takes well under a second.
export function plan(week) {
  const b = brief(week), opts = [];
  const doneDay = (d, i) => ({ i, date: week.dates[i], past: true, done: d.done, kind: d.done.some(r => r.hard && r.bike) ? 'hard' : null, min: d.done.filter(r => r.bike).reduce((a, r) => a + r.min, 0), ...(d.done.some(r => r.bike) && !ownRides(week, i).length ? { off: true } : {}) });
  for (let i = b.from; i < 7; i++) {
    const day = week.days[i], base = { i, date: week.dates[i] };
    if (i === week.today && ownRides(week, i).length) { opts.push([{ ...doneDay(day, i), q: 0 }]); continue; }
    const lock = week.locks[week.dates[i]];
    if (lock) {
      const p = place(week, i, lock.kind, lock.min, lock.start);
      opts.push([{ ...base, kind: lock.kind, min: lock.min, start: p?.start ?? null, inside: !!p?.inside, light: p?.light ?? true, bad: p?.bad ?? '', locked: true, wanted: lock.start ?? null, clash: !p, q: 0 }]);
      continue;
    }
    if (i === b.here) { opts.push([{ ...base, kind: 'event', min: b.next.minutes ?? KINDS.event.min, start: b.next.start ?? 540, light: true, q: 0 }]); continue; }
    const known = b.r ?? 72, r = i === week.today ? known : i === week.today + 1 && week.today >= 0 ? Math.max(known, Math.round((known + 75) / 2)) : 75;
    const tired = Math.max(0, 65 - r), worn = Math.max(0, 45 - r), draining = day.events.some(e => e.draining);
    const was = week.settled?.[week.dates[i]], keep = (kind, min) => was?.kind === kind && was.min === min ? KEEP : 0;
    const list = [{ ...base, kind: 'rest', min: 0, start: null, light: true, q: (worn ? 8 : 0) + keep('rest', 0) }];
    const tryKinds = [['recovery', 40], ...(b.ride < 90 ? [...new Set([45, b.ride])] : [60, 90]).map(m => ['endurance', m]), ...b.keys.map(k => [k, KINDS[k].min])];
    if (b.wantLong) tryKinds.push(['long', b.longMin]);
    const had = new Set();
    for (const [kind, ask] of tryKinds) {
      if (eve(b, week.dates[i]) && (ask > 60 || KINDS[kind].hard)) continue; // the day before an event stays easy
      const p = squeeze(week, i, kind, ask);
      if (!p || had.has(kind + p.min)) continue;
      had.add(kind + p.min);
      const min = p.min, hard = KINDS[kind].hard;
      let q = p.q / 2 + keep(kind, min) - (p.lost ?? 0) / 5; // better on a day with time for all of it
      if (hard || kind === 'long') {
        if (tired) q -= 10 + tired * 2;
        if (draining) q -= 16;
      }
      if (hard && i === week.today && b.r != null && b.r >= 70) q += 14; // use a good day while you have it
      if (kind === 'long') q += (i > 4 ? 6 : -6) - (p.light || p.inside || week.profile.dark ? 0 : 20) - (p.bad ? 8 : 0);
      if (kind === 'endurance' && worn) q -= (10 + worn) * min / 60;
      if (kind === 'recovery') q += worn ? 6 : -4;
      list.push({ ...base, kind, min, start: p.start, inside: p.inside, light: p.light, bad: p.bad, ...(p.cut ? { cut: p.cut } : {}), ...(p.short ? { short: p.short } : {}), q });
    }
    opts.push(list);
  }
  const before = week.days.slice(0, b.from).map(doneDay);
  const restDone = before.filter(isOff).length, last = before.at(-1);
  let best = [], top = -Infinity;
  const cur = [];
  const go = (n, q, mins, hard, longs, rests, prev) => {
    if (n === opts.length) {
      const gap = (mins - b.total) / 60;
      q -= gap > 0 ? gap * 14 : -gap * 10;
      q -= 22 * Math.abs(hard - b.want) + Math.max(0, b.rest - rests) * 30;
      q -= longs > 1 ? 40 * (longs - 1) : b.wantLong && !longs ? 26 : 0;
      if (q > top) { top = q; best = cur.slice(); }
      return;
    }
    for (const o of opts[n]) {
      const level = o.kind === 'hard' || KINDS[o.kind]?.hard ? 2 : o.kind === 'long' || o.kind === 'event' ? 1 : 0;
      let p = level && prev ? (level + prev === 4 ? 26 : 7) : 0;
      if (level === 2) for (let j = 0; j < n; j++) if (cur[j].kind === o.kind) p += 9;
      cur[n] = o;
      go(n + 1, q + o.q - p, mins + (o.past ? 0 : o.min), hard + (level === 2 && !o.past), longs + (level === 1), rests + !o.min, level);
    }
  };
  const cycling = week.days.map((_, i) => i < b.from ? 0 : toCome(week, i)); // riding there and back counts towards the week's hours
  go(0, 0, b.doneMin + cycling.reduce((a, m) => a + m, 0), 0, 0, restDone, last?.kind === 'hard' ? 2 : last?.min >= 150 ? 1 : 0);
  const days = [...before, ...best.map(({ q, ...d }) => d)];
  for (const d of days) {
    const legs = d.i < b.from ? [] : trips(week, d.i); if (!legs.length) continue;
    const ridden = d.past ? 0 : week.days[d.i].done.filter(r => r.bike).reduce((a, r) => a + r.min, 0);
    d.trips = legs; if (cycling[d.i] + ridden) d.commute = cycling[d.i] + ridden;
  }
  addStrength(week, b, days);
  return { brief: b, days };
}

// One plain call for today: push, hold back or rest, with the main reason.
export function verdict(week, { days }) {
  const d = days[week.today], r = readiness(week);
  if (!d) return null;
  if (d.past) return { call: 'done', title: 'Done for today', text: 'You have already ridden.' };
  const K = KINDS[d.kind], events = week.days[week.today].events, call = d.kind === 'rest' ? 'rest' : K.hard || d.kind === 'long' || d.kind === 'event' ? 'push' : 'hold';
  const why = r != null && r < 45 ? 'Your recovery is low.' : week.load === 'heavy' && call !== 'push' ? 'The last seven days were heavy.' : events.some(e => e.draining) && call !== 'push' ? 'Today is already draining.'
    : r != null && r < 65 && call !== 'push' ? 'You are only partly recovered.' : call === 'push' ? (r != null && r >= 65 ? 'You are recovered and there is room for it.' : r == null ? 'It is a key day in your week. Check in first if you feel off.' : 'It is a key day, so ease off if your legs disagree.') : 'Easy days leave you fresher for the hard ones.';
  return { call, title: { push: 'Push today', hold: 'Hold back today', rest: 'Rest today' }[call], text: why };
}

// Which rides still to come matter most, and which one to leave out first when the week gets busy.
// The hard sessions and the long ride come first. Of the easy rides, the shortest goes first, and the later one when they are as long.
export function priorities(week, { days }) {
  const open = days.filter(d => !d.past && d.min && d.kind !== 'event');
  const key = open.filter(d => KINDS[d.kind].hard || d.kind === 'long'), easy = open.filter(d => !key.includes(d) && !d.locked).sort((a, b) => a.min - b.min || b.i - a.i);
  if (!key.length || !easy.length) return null;
  return { key: key.map(d => d.date), first: easy[0].date, text: `${list(key.map(d => `${DAYS[d.i]}’s ${inText(d)}`))} ${key.length > 1 ? 'matter' : 'matters'} most this week. If you run out of time, leave out ${DAYS[easy[0].i]}’s ${inText(easy[0])} first.` };
}
const inText = d => ({ recovery: 'recovery spin', endurance: 'endurance ride', sweetspot: 'sweet spot session', threshold: 'threshold session', vo2: 'short hard efforts', climb: 'climbing repeats', long: 'long ride', event: 'event' })[d.kind];

// Strength fits around the riding: never the day before a hard or long ride, and spread through the week.
export const STRENGTH_MIN = 30;
export const STRENGTH_HOW = 'two or three leg exercises, such as squats and single-leg presses, 3 sets of 4 to 10. Start light and learn the movement, then build up to heavy weights over several weeks. Get someone to check your technique before adding weight, and stop if it hurts.';
function addStrength(week, b, days) {
  const goal = week.goals.find(g => g.type === 'strength');
  if (!goal || b.phase?.left === 0) return;
  let need = Math.min(b.taper || b.phase?.easy ? 1 : 3, Math.round(goal.target * (7 - b.from) / 7));
  const big = d => d && (KINDS[d.kind]?.hard || d.kind === 'long' || d.kind === 'event'), picked = [];
  while (need-- > 0) {
    let best = null;
    for (const d of days) {
      if (d.past || d.strength || d.kind === 'event' || big(days[d.i + 1]) || eve(b, d.date) || week.skips?.[d.date] || d.i === week.today && b.r != null && b.r < 45) continue;
      const busy = { ...week, days: week.days.map((x, i) => i === d.i && d.start != null ? { ...x, events: [...x.events, { start: d.start, end: d.start + d.min }] } : x) };
      const p = place(busy, d.i, 'recovery', STRENGTH_MIN);
      if (!p) continue;
      const near = Math.min(9, ...picked.map(i => Math.abs(i - d.i)));
      const q = (d.kind === 'long' ? -6 : 0) + (near < 2 ? -12 : near < 3 ? -3 : 0) + p.q / 10 - (week.days[d.i].events.some(e => e.draining) ? 4 : 0);
      if (!best || q > best.q) best = { q, d, start: p.start };
    }
    if (!best) return;
    best.d.strength = { start: best.start, min: STRENGTH_MIN }; picked.push(best.d.i);
  }
}

// The shape of a session as [minutes, percent of FTP].
export function segments(kind, min) {
  if (!min) return [];
  if (kind === 'event') return [[min, 72]];
  if (kind === 'recovery') return [[min, 50]];
  const set = { sweetspot: [3, 12, 4, 91, 55], threshold: [4, 8, 4, 100, 55], vo2: [5, 3, 3, 115, 50], climb: [5, 6, 5, 97, 50] }[kind];
  if (!set) return min < 35 ? [[min, 65]] : [[10, 55], [min - 20, 68], [10, 55]];
  let [n, on, off, hi, lo] = set;
  const len = k => k * on + (k - 1) * off;
  while (n > 1 && len(n) + 12 > min) n--;
  while (len(n + 1) + 25 <= min && n < 8) n++;
  if (len(n) + 6 > min) return [[min, 60]];
  const left = min - len(n), warm = Math.ceil(left * .6), mid = [];
  for (let i = 0; i < n; i++) { mid.push([on, hi]); if (i < n - 1) mid.push([off, lo]); }
  return [[warm, 58], ...mid, [left - warm, 50]];
}

// How hard to go, in each of the ways a session can be followed. `p` is percent of FTP.
// A range and not one number, because outdoors a device given one exact number complains all the time.
export const powerRange = p => p > 80 ? [p - 3, p + 3] : [Math.max(40, p - 8), p <= 50 ? 55 : p + 7];
const effortOf = p => p > 105 ? 9 : p > 95 ? 8 : p > 80 ? 7 : p > 55 ? 3 : 2;
const FEEL = { 2: 'very easy', 3: 'easy, you can talk in sentences', 7: 'hard but steady, you can say a few words', 8: 'very hard, you can only manage a word or two', 9: 'close to your limit' };
// Percent of the highest heart rate. Usual training zones count from threshold heart rate, taken here as 90% of the highest,
// as the training load does. Efforts above FTP get none: they are over before the heart catches up.
const heartRange = (p, part) => p > 105 ? null : p > 95 ? [86, 93] : p > 80 ? [81, 87] : part === 'steady' ? p > 55 ? [62, 75] : [50, 65] : [50, 75];

// A session step by step, for a device, the guided session and the calendar. `part` is warm, work, easy, steady or cool.
export function steps(profile, kind, min) {
  const seg = segments(kind, min), n = seg.filter(s => s[1] > 80).length, W = profile.ftp, H = profile.maxHr;
  let k = 0;
  return seg.map(([m, p], i) => {
    const part = p > 80 ? 'work' : seg.length === 1 ? 'steady' : i === 0 ? 'warm' : i === seg.length - 1 ? 'cool' : n ? 'easy' : 'steady';
    const power = powerRange(p), heart = heartRange(p, part), effort = effortOf(p);
    const watts = W ? power.map(x => Math.round(W * x / 500) * 5) : null, hr = H && heart ? heart.map(x => Math.round(H * x / 100)) : null;
    return {
      part, name: { warm: 'Warm up', work: `Hard ${p > 80 ? ++k : k} of ${n}`, easy: 'Easy', steady: 'Steady', cool: 'Cool down' }[part], min: m, power, watts, hr, effort,
      aim: { power: watts ? `${watts[0]} to ${watts[1]} W` : `${power[0]} to ${power[1]}% of FTP`, hr: hr && `${hr[0]} to ${hr[1]} bpm`, effort: `${effort} out of 10, ${FEEL[effort]}` },
    };
  });
}
// The ways this rider can follow a session, best first. Everyone can go by how hard it feels.
export const ways = profile => [profile.power && 'power', profile.maxHr && 'hr', 'effort'].filter(Boolean);
export const wayFor = (profile, wanted) => ways(profile).includes(wanted) ? wanted : ways(profile)[0];
export const stepsText = (list, way) => list.map(s => `${s.name}: ${dur(s.min)}, ${s.aim[way] ?? s.aim.effort}`).join('\n');

export function target(profile, kind, min) {
  const seg = segments(kind, min), hard = seg.filter(s => s[1] > 80);
  const watts = profile.power && profile.ftp ? p => Math.round(profile.ftp * p / 500) * 5 : null;
  if (!seg.length) return 'No riding. Walk or stretch if you feel like it';
  if (kind === 'event') return 'Start easier than feels right, and eat early';
  const main = steps(profile, kind, min).find(s => hard.length ? s.part === 'work' : s.part === 'steady'), beats = !watts && main?.hr ? `, about ${main.aim.hr}` : '';
  if (hard.length) {
    const p = hard[0][1];
    return `${hard.length} × ${hard[0][0]} min at ${watts ? `${watts(p - 3)} to ${watts(p + 3)} W` : `${effortOf(p)} out of 10 effort${beats}`}, easy between`;
  }
  if (kind === 'recovery') return watts ? `Stay under ${watts(55)} W` : 'Very easy, 2 out of 10 effort' + beats;
  return watts ? `Steady at ${watts(60)} to ${watts(75)} W` : 'Steady, you can still talk in sentences' + beats;
}

export const label = d => d.past ? (d.min ? `${dur(d.min)} ridden` : 'No ride recorded') : d.min ? `${KINDS[d.kind].name}, ${dur(d.min)}` : KINDS[d.kind].name;

// An easy ride says what it is saving the legs for, and how to tell when it has stopped being easy.
function whyEasy({ days }, i) {
  const big = d => d && (KINDS[d.kind]?.hard || ['hard', 'long', 'event'].includes(d.kind)), next = days.slice(i + 1, i + 4).find(big), last = days[i - 1];
  const when = next && (next.i === i + 1 ? 'tomorrow' : DAYS[next.i]);
  return (next ? `It leaves your legs fresher for ${when === 'tomorrow' ? 'tomorrow’s' : when + '’s'} ${inText(next)}.` : big(last) && last.min ? `It comes the day after ${last.past ? 'a hard ride' : inText(last) === 'event' ? 'your event' : `your ${inText(last)}`}, so your legs get a break.` : 'Riding every day hard would leave you too tired for the sessions that count.')
    + ' If you can’t talk in full sentences, slow down, even if it feels too slow.';
}
const hardParts = (kind, min) => segments(kind, min).filter(s => s[1] > 80).length;

// Each reason is [label, text], plus the id of its entry in science.js when there is research behind the rule.
export function reasons(week, P, i) {
  const x = P.days[i], b = P.brief, day = week.days[i], out = [];
  if (x.past) return [['Done', x.min ? 'Counted in this week’s hours and your training load.' : 'If you rode, add it on the Rides page.']];
  const K = KINDS[x.kind];
  const events = day.events.length ? day.events.map(e => `${e.title} ${e.allDay ? 'all day' : `${hm(e.start)} to ${hm(e.end)}`}`).join(', ') : '';
  if (x.kind === 'event') {
    out.push(['Goal', `${b.next.name}. The days before it are kept light.`, 'taper']);
    const over = day.events.filter(e => e.start < x.start + x.min && e.end > x.start).map(e => e.title);
    if (over.length) out.push(['Clash', `This overlaps with ${over.join(' and ')}.`]);
    return out;
  }
  if (x.clash) out.push(['Clash', x.wanted != null ? `Your chosen time of ${hm(x.wanted)} isn’t free.` : `There is no free ${dur(x.min)} gap.`]);
  if (x.locked) out.push(['Your choice', 'You set this one, so the rest of the week is planned around it.']);
  if (i === week.today) {
    if (b.r == null) out.push(['Recovery', 'You haven’t checked in this morning, so this assumes a normal day.', 'recovery']);
    else {
      const c = week.check, bits = [c.sleep != null && `${+c.sleep.toFixed(1)} h sleep`, c.hrv && { low: 'low HRV', unbalanced: 'HRV a bit off', balanced: 'normal HRV' }[c.hrv], c.legs && `${c.legs === 'ok' ? 'normal' : c.legs} legs`, week.load === 'heavy' && 'a heavy week of training', week.load === 'light' && 'a light week of training'].filter(Boolean);
      out.push(['Recovery', `${b.r} out of 100 from ${bits.join(', ')}. ` + (b.r < 45 ? 'That is too low for hard work.' : b.r < 65 ? 'Hard work is better kept for another day.' : K.hard ? 'Good enough for hard work.' : 'Hard work is possible, but it fits better on another day.'), 'recovery']);
    }
  } else if (i === week.today + 1 && b.r != null && b.r < 65) out.push(['Recovery', 'You are tired today, so tomorrow is judged carefully too.', 'recovery']);
  out.push(['Calendar', events ? events + (x.start != null ? `. This fits at ${hm(x.start)}.` : '.') : 'Nothing booked.']);
  if (day.events.some(e => e.draining)) out.push(['Commitments', 'Marked as a draining day' + (K.hard || x.kind === 'long' ? '.' : ', so nothing hard is planned.'), 'draining']);
  if (x.trips) {
    const legs = x.trips, away = legs.find(l => !l.home), home = legs.findLast(l => l.home), bad = legs.find(l => l.bad);
    out.push(['Travel', [away && `you leave at ${hm(away.start)}`, home && `you’re home at ${hm(home.end)}`].filter(Boolean).join(' and ').replace(/^y/, 'Y') + '.' + (x.commute ? ` The ride there and back adds ${dur(x.commute)} of easy riding to your week.` : '') + (bad ? ` ${skyLine(skyOver(week, i, bad.bad) ?? { kind: bad.bad, when: '' })}, so the plan doesn’t count on you cycling${legs.every(l => l.bad) ? '' : ' every time'}.` : ''), ...(x.commute ? ['commute'] : [])]);
  }
  const always = x.inside && week.profile.indoors, over = skyOver(week, i);
  if (x.start != null) {
    const gap = x.cut ? ` It is ${dur(x.min)} and not ${dur(x.cut)}, because that is the longest you ride indoors.` : '';
    if (always) out.push(['Indoors', 'You chose to ride indoors.' + gap, 'indoor']);
    else if (x.bad) out.push(['Weather', `${skyLine(skyOver(week, i, x.bad) ?? { kind: x.bad, when: '' })}, so ${x.inside ? 'this one is indoors.' + gap : x.bad === 'rain' ? 'dress for it.' : 'check before you set off.'}`, ...(x.inside ? ['indoor'] : [])]);
    else if (over) out.push(['Weather', `${skyLine(over)}. This fits around it.`]);
    if (!x.light && !always && !(x.inside && x.bad)) out.push(['Daylight', ...(x.inside ? ['Some of this would be in the dark, so it’s indoors.' + gap, 'indoor'] : ['Some of this ride is in the dark, so take lights.'])]);
  } else if (over && over.kind !== 'rain' && !week.profile.trainer && !x.locked) out.push(['Weather', `${skyLine(over)}, and you haven’t said you can ride indoors.`]);
  if (x.short) out.push(['Length', `${dur(x.min)} and not ${dur(x.short.from)}, because ${x.short.why === 'gap' ? 'that is the most that fits around your calendar' : 'that is the longest you ride on a weekday'}. It has ${hardParts(x.kind, x.min) < hardParts(x.kind, x.short.from) ? 'fewer hard efforts' : 'less easy riding around the hard efforts'}, each as hard as before.`, 'hard']);
  if (x.strength) out.push(['Strength', `${STRENGTH_MIN} minutes at ${hm(x.strength.start)}: ${STRENGTH_HOW}`, 'strength']);
  if (b.phase && x.kind !== 'rest') out.push(['Season', b.phase.easy ? 'An easier week, so tiredness from the last few can clear.' : { base: 'Base phase: steady work that everything else builds on.', build: 'Build phase: harder sessions aimed at your event.', peak: 'Peak phase: sharp and specific.', taper: 'Taper: about half the riding with the hard efforts kept in, so you arrive fresh.' }[b.phase.phase], b.phase.phase === 'taper' ? 'taper' : 'season']);
  if (b.building && x.kind !== 'rest' && !x.locked) out.push(['Building up', `This week starts from what you ride now and aims for about ${+(b.target / 60).toFixed(1)} hours. Each week can be a little longer, up to your ${+(b.building / 60).toFixed(1)}.`, 'start']);
  const L = b.lead;
  if (K.hard && L) out.push(['Goal', { ftp: L.target ? `Builds towards an FTP of ${L.target} W.` : 'Hard riding, to get you stronger.', event: b.next ? `Prepares you for ${b.next.name}, ${count(Math.round(b.toNext / 7), 'week')} away.` : 'Builds strength for your event.', hours: 'Adds quality to your weekly hours.', long: 'Adds harder work alongside your longer rides.' }[L.type], 'hard']);
  else if (x.kind === 'long') out.push(['Goal', 'The biggest ride of the week, for endurance.' + (x.cut ? x.inside ? '' : ` It is ${dur(x.min)} and not ${dur(x.cut)}, so that it fits outside.` : x.locked || b.longMin >= b.longAim ? '' : week.longest == null ? ` It builds up from what you ride now, and not straight to ${dur(b.longAim)}.` : ` Your longest in the last 30 days was ${dur(week.longest)}, so this ${b.longMin > week.longest + 15 && b.longMin === 90 ? `is the shortest long ride the app plans, and not ${dur(b.longAim)}. Cut it short if it’s too much.` : `goes a step further and not straight to ${dur(b.longAim)}.`}`), 'long']);
  else if (x.kind === 'rest' && !x.locked) out.push(['Goal', b.taper ? 'Your event is close, so a day off helps you arrive fresh.' : 'A day off, so tiredness from training can clear.', b.taper ? 'taper' : 'rest']);
  else if (x.kind === 'endurance') out.push(['Goal', `Adds easy time towards ${+(b.target / 60).toFixed(1)} hours this week.`, 'easy']);
  if (x.kind === 'endurance' || x.kind === 'recovery') out.push(['Why easy', whyEasy(P, i), 'talk']);
  return out;
}

// What today's session hangs on, for the connection lines: [{ id, name, text, turned }]. Null when the day isn't the plan's to choose.
// `turned` is worked out, not guessed: put an ordinary value in that input's place, and today's session comes out different.
export function links(week, P) {
  const now = week.today, x = P.days[now], day = week.days[now], c = week.check ?? {};
  if (!x || x.past || x.locked || x.kind === 'event') return null;
  const today = d => w => ({ ...w, days: w.days.map((o, i) => i === now ? { ...o, ...d } : o) }), check = d => w => ({ ...w, check: { ...w.check, ...d } });
  const events = [...day.events].sort((a, b) => a.start - b.start), before = events.filter(e => x.start != null && e.end <= x.start), after = events.find(e => x.start != null && e.start >= x.start);
  const out = [{ id: 'calendar', name: 'Calendar', odd: events.length > 0, usual: today({ events: [] }),
    text: !events.length ? 'Nothing booked' : before.length ? `Free after ${hm(Math.max(...before.map(e => e.end)))}` : after ? `Free until ${hm(after.start)}` : events[0].title + (events.length > 1 ? ` and ${events.length - 1} more` : '') }];
  if (x.trips) { const home = x.trips.findLast(l => l.home); out.push({ id: 'travel', name: 'Travel', text: home ? `Home at ${hm(home.end)}` : `Leave at ${hm(x.trips[0].start)}`, odd: true, usual: today({ events: day.events.map(e => ({ ...e, away: false })) }) }); }
  if (c.sleep != null) out.push({ id: 'sleep', name: 'Sleep', text: count(+c.sleep.toFixed(1), 'hour'), odd: c.sleep < 7, usual: check({ sleep: 7.5 }) });
  if (c.hrv) out.push({ id: 'hrv', name: 'HRV', text: { low: 'Low', unbalanced: 'A bit off', balanced: 'Normal' }[c.hrv], odd: c.hrv !== 'balanced', usual: check({ hrv: 'balanced' }) });
  if (c.legs) out.push({ id: 'legs', name: 'Legs', text: { heavy: 'Heavy', ok: 'Normal', fresh: 'Fresh' }[c.legs], odd: c.legs === 'heavy', usual: check({ legs: 'ok' }) });
  if (week.load === 'heavy') out.push({ id: 'load', name: 'Last 7 days', text: 'Heavy', odd: true, usual: w => ({ ...w, load: 'usual' }) });
  const sky = skyOver(week, now);
  if (day.forecast) out.push({ id: 'weather', name: 'Weather', text: sky ? SKY[sky.kind] + sky.when : 'No heavy rain', odd: !!sky, usual: today({ rain: false, ice: false, sky: null }) });
  const odd = out.filter(l => l.odd), without = list => { const d = list.length ? plan(list.reduce((w, l) => l.usual(w), week)).days[now] : x; return `${d.kind} ${d.min} ${!!d.inside}`; }, is = without([]);
  let turned = odd.filter(l => without([l]) !== is);
  if (!turned.length && odd.length > 1) { // two at once can hide each other, so look at each on its own
    const plain = without(odd);
    if (plain !== is) { turned = odd.filter(l => without(odd.filter(o => o !== l)) !== plain); if (!turned.length) turned = odd; }
  }
  return out.map(l => ({ id: l.id, name: l.name, text: l.text, turned: turned.includes(l) }));
}

// What each of the simple settings is doing to the week on screen, in a few words.
const list = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0];
export function around(week, P) {
  const D = P.days.filter(d => d.i >= P.brief.from), p = week.profile, open = D.filter(d => !d.past && d.min && d.kind !== 'event'), inside = open.filter(d => d.inside).length;
  const known = D.filter(d => week.days[d.i].forecast), bad = {};
  for (const d of known) { const o = skyOver(week, d.i); if (o) (bad[o.kind] ??= []).push(DAYS[d.i]); }
  const legs = D.flatMap(d => d.trips ?? []), cycled = D.reduce((a, d) => a + (d.commute ?? 0), 0), left = D.filter(d => d.trips?.some(l => l.bad)).length;
  return {
    town: p.lat == null ? 'Adds the weather and your own daylight hours' : !known.length ? (week.silent ? 'The weather service isn’t answering. Your plan carries on without it' : 'There is no forecast for these days') : Object.entries(bad).map(([k, d]) => `${SKY[k]} on ${list(d)}`).join('. ') || 'Nothing in the forecast gets in the way',
    weekday: ((n, most) => n ? `${count(n, 'hard session')} shortened to fit` : most ? 'Nothing had to be shortened this week' : 'Hard sessions get shorter when a day has no room for all of one')(open.filter(d => d.short).length, p.weekdayMax),
    outside: `${count(open.length - inside, 'session')} outdoors`,
    indoors: p.trainer ? `${count(inside, 'session')} indoors` : 'Bad weather can move or drop a session',
    travel: !p.travel ? 'Keeps your travel time free' : !legs.length ? 'Nothing here is marked as away from home yet. Pick a day in your week to mark it' : p.cycleIn ? `${dur(cycled)} of riding there and back${left ? `, leaving out ${count(left, 'day')} with bad weather` : ''}` : `Travel is kept free on ${count(D.filter(d => d.trips).length, 'day')}`,
  };
}

export function progress(week, P, g) {
  const D = P.days, total = D.reduce((a, d) => a + d.min + (d.commute ?? 0), 0) / 60;
  const hard = D.filter(d => d.kind === 'hard' || KINDS[d.kind]?.hard).length, long = Math.max(...D.map(d => d.min));
  if (g.type === 'hours') return P.brief.building ? `${total.toFixed(1)} hours this week, building up to ${g.target}` : `${total.toFixed(1)} of ${g.target} hours this week`;
  if (g.type === 'ftp') return `${count(hard, 'hard session')} this week`;
  if (g.type === 'rest') return `${count(D.filter(isOff).length, 'day')} off this week`;
  if (g.type === 'strength') return `${count(D.filter(d => d.strength).length, 'session')} planned this week`;
  if (g.type === 'long') return `Longest ride is ${dur(long)}`;
  if (g.type === 'event') {
    if (!parseDate(g.date)) return 'Add a date';
    const n = daysBetween(week.dates[clamp(week.today, 0, 6)], g.date);
    return n < 0 ? 'This date has passed' : n < 14 ? `${count(n, 'day')} to go` : `${count(Math.round(n / 7), 'week')} to go`;
  }
  return 'Used when you plan with the AI';
}

export const goalText = g => ({
  hours: () => `ride ${g.target} hours a week`, ftp: () => g.target ? `raise FTP to ${g.target} W` : 'get stronger',
  strength: () => `${count(g.target, 'strength session')} a week`,
  rest: () => `at least ${count(g.target, 'rest day')} a week`, long: () => `a long ride of ${g.target} hours`,
  event: () => g.name + (parseDate(g.date) ? ` on ${parseDate(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''),
  own: () => g.name,
}[g.type])();

// What moved between two versions of the same week.
export function diff(A, B) {
  return B.days.filter((x, i) => { const y = A.days[i]; return !x.past && !y.past && (x.kind !== y.kind || x.min !== y.min || x.start !== y.start); }).map(x => {
    const y = A.days[x.i], same = x.kind === y.kind && x.min === y.min;
    return {
      date: x.date, day: DAYS[x.i],
      from: same && y.start != null ? hm(y.start) : label(y),
      to: same ? (x.start != null ? `${label(x)} at ${hm(x.start)}` : 'no free gap') : label(x),
    };
  });
}
