// Gathers what is stored into one `week` for the planning rules, then shapes the answer for the page.
import * as E from '../shared/engine.js';
import { sunTimes } from '../shared/sun.js';
import { eventsFor } from './events.js';
import { loadSummary, withLoad } from './rides.js';
import { nameOf } from './sources.js';

const LONDON = { lat: 51.5, lon: -.12 }; // only used for daylight until the rider sets a town

// What the rider does every week, as events on each of the given dates.
export function routineFor(state, dates) {
  const on = date => (state.routine ?? []).filter(r => r.days.includes((E.parseDate(date).getDay() + 6) % 7)).map(({ id, days, ...r }) => ({ ...r, id: `${id}@${date}`, repeat: id }));
  return Object.fromEntries(dates.map(d => [d, on(d)]));
}
// The most minutes ridden in any of the four weeks before this one.
function fullest(rides, today) {
  const a = E.mondayOf(today);
  return Math.max(0, ...[1, 2, 3, 4].map(n => rides.filter(r => r.bike && r.date >= E.addDays(a, -7 * n) && r.date < E.addDays(a, 7 - 7 * n)).reduce((t, r) => t + r.min, 0))) || null;
}

export function buildWeek(store, state, monday, { now = new Date(), forecast = null, may = () => true, linked: given = null, settled = null } = {}) {
  const today = E.iso(now), dates = [0, 1, 2, 3, 4, 5, 6].map(i => E.addDays(monday, i)), p = state.profile;
  const at = E.daysBetween(monday, today), linked = given ?? eventsFor(store, dates), routine = routineFor(state, dates);
  const stored = (...a) => store.rides(...a).filter(r => may(r.source, r.via));
  const rides = stored(E.addDays(today, -60)).map(r => withLoad(r, p));
  const older = monday < E.addDays(today, -60) ? stored(monday, E.addDays(monday, 7)).map(r => withLoad(r, p)) : rides;
  const load = loadSummary(rides, today), own = state.checks[today] ?? {}, night = store.night(today, may);
  const merged = { sleep: own.sleep ?? night.sleep, hrv: own.hrv ?? night.hrv, legs: own.legs ?? null };
  const week = {
    monday, dates, today: at < 0 ? -1 : at > 6 ? 7 : at, now: now.getHours() * 60 + now.getMinutes(),
    check: Object.values(merged).some(v => v != null) ? merged : null, load: load.state,
    longest: Math.max(0, ...rides.filter(r => r.bike && r.date >= E.addDays(today, -30)).map(r => r.min)) || null,
    recent: fullest(rides, today), settled,
    profile: p, silent: p.lat != null && !forecast, goals: state.goals, locks: state.locks, skips: state.skips,
    days: dates.map(date => {
      const all = [
        ...[...linked[date], ...routine[date]].map(e => ({ ...e, ...state.marks[e.id], date, away: state.away?.[E.titleKey(e.title)] ?? !!e.away })),
        ...state.events.filter(e => e.date === date).map(e => ({ ...e, own: true, away: !!state.away?.[E.titleKey(e.title)] })),
      ].sort((a, b) => a.start - b.start);
      const w = forecast?.[date];
      return { events: all.filter(e => !e.ignore), ignored: all.filter(e => e.ignore).length, done: older.filter(r => r.date === date).reverse(), rain: !!w?.rain, ice: !!w?.ice, sky: E.skyOf(w?.hours, p), forecast: !!w, ...sunTimes(E.parseDate(date), p.lat ?? LONDON.lat, p.lon ?? LONDON.lon) };
    }),
  };
  return { week, load, from: { sleep: own.sleep == null ? nameOf(night.sleepFrom) : null, hrv: own.hrv == null && night.hrv ? nameOf(night.hrvFrom) : null, load: [...new Set(rides.filter(r => r.date >= E.addDays(today, -35)).map(r => nameOf(r.source)))].filter(Boolean).join(' and ') || null } };
}

export function view(store, state, monday, opts) {
  const { week, load, from } = buildWeek(store, state, monday, opts), P = E.plan(week), k = week.check;
  const total = P.days.reduce((a, d) => a + d.min + (d.commute ?? 0), 0);
  return {
    plan: P,
    json: {
      monday, today: E.iso(opts?.now ?? new Date()), thisWeek: week.today >= 0 && week.today < 7, now: week.now,
      check: { ...(k ?? { sleep: null, hrv: null, legs: null }), score: week.today >= 0 && week.today < 7 ? E.readiness(week) : null, from }, load,
      sum: { min: total, hard: P.days.filter(d => d.kind === 'hard' || E.KINDS[d.kind]?.hard).length, off: P.days.filter(E.isOff).length },
      days: P.days.map((d, i) => ({
        ...d, done: undefined, day: E.DAYS[i], today: i === week.today, label: E.label(d), name: d.past ? (d.min ? 'Ridden' : 'No ride recorded') : E.KINDS[d.kind].name, hard: d.kind === 'hard' || !!E.KINDS[d.kind]?.hard, fixed: !!E.KINDS[d.kind]?.fixed,
        target: d.past ? '' : !d.min && d.commute ? 'Nothing more than your ride there and back' : E.target(state.profile, d.kind, d.min), segments: d.past ? [] : E.segments(d.kind, d.min), steps: d.past ? [] : E.steps(state.profile, d.kind, d.min), reasons: E.reasons(week, P, i),
        events: week.days[i].events, ignored: week.days[i].ignored, noStrength: !!state.skips[d.date], rides: week.days[i].done.map(r => ({ id: r.id, name: r.name, min: r.min, km: r.km, load: r.load, start: E.toMin(r.start.slice(11, 16)), hard: r.hard })),
      })),
      goals: state.goals.map(g => ({ ...g, progress: E.progress(week, P, g) })),
      season: E.season(state.goals, E.iso(opts?.now ?? new Date()), state.profile, week.recent),
      verdict: E.verdict(week, P), priorities: E.priorities(week, P), links: E.links(week, P), around: E.around(week, P), ways: E.ways(state.profile), profile: state.profile, setup: state.setup, routine: state.routine ?? [],
      askHrv: k?.hrv != null || (state.profile.hrv ?? Object.values(state.checks).some(c => c.hrv != null)), // only for riders who have it
    },
  };
}
