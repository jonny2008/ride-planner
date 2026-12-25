// Every change to the plan goes through here, whether it came from the page or was suggested by the AI.
// Anything malformed is skipped, so it can never reach the plan.
import { randomUUID } from 'node:crypto';
import { same } from './sources.js';
import { DAYS, GOAL_LIMITS, KINDS, LEVELS, clamp, dur, goalText, hm, parseDate, titleKey, toMin } from '../shared/engine.js';

const HRV = ['low', 'unbalanced', 'balanced'], LEGS = ['heavy', 'ok', 'fresh'];
const newId = p => p + randomUUID().slice(0, 8);
const has = v => v !== undefined && v !== null && v !== '';
const number = v => has(v) && typeof v !== 'boolean' && Number.isFinite(Number(v)) ? Number(v) : null;
const cap = s => s[0].toUpperCase() + s.slice(1);

export function dayName(date, today) {
  const d = parseDate(date);
  return date === today ? 'Today' : `${DAYS[(d.getDay() + 6) % 7]} ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'long' })}`;
}

function goalFrom(c, old) {
  const type = old?.type ?? c.type, g = { id: old?.id ?? newId('g'), type };
  if (Object.hasOwn(GOAL_LIMITS, type)) {
    const t = number(c.target) ?? old?.target;
    if (t == null && type !== 'ftp') return null; // getting stronger works without a number
    g.target = t == null ? null : clamp(t, ...GOAL_LIMITS[type]);
  } else if (type === 'event') {
    g.name = String(has(c.name) ? c.name : old?.name ?? 'My event').trim().slice(0, 80) || 'My event';
    g.date = parseDate(c.date) ? c.date : old?.date ?? '';
    const start = c.start === undefined ? old?.start : toMin(c.start) ?? undefined, minutes = c.minutes === undefined ? old?.minutes : number(c.minutes) ? clamp(Math.round(number(c.minutes) / 15) * 15, 30, 720) : undefined;
    if (start !== undefined) g.start = start; // left out, an event is taken to start at 09:00 and last four hours
    if (minutes !== undefined) g.minutes = minutes;
    g.flat = typeof c.flat === 'boolean' ? c.flat : old?.flat ?? false;
  } else if (type === 'own') {
    g.name = String(has(c.name) ? c.name : old?.name ?? '').trim().slice(0, 160);
    if (!g.name) return null;
  } else return null;
  return g;
}

const ops = {
  add_goal(s, c) {
    const g = goalFrom(c);
    if (!g) return;
    const old = Object.hasOwn(GOAL_LIMITS, g.type) && s.goals.find(x => x.type === g.type);
    if (old) { if (g.target == null) return; if (old.target !== g.target) delete old.from; old.target = g.target; } else if (s.goals.length < 20) c.first === true ? s.goals.unshift(g) : s.goals.push(g); else return;
    return (old ? 'Goal changed: ' : 'New goal: ') + goalText(g);
  },
  update_goal(s, c) {
    const i = s.goals.findIndex(x => x.id === c.id), g = i >= 0 && goalFrom(c, s.goals[i]);
    if (!g) return;
    if (s.goals[i].from && same(s.goals[i], g)) g.from = s.goals[i].from; // unless the rider changed it
    s.goals.splice(i, 1);
    c.first === true ? s.goals.unshift(g) : s.goals.splice(i, 0, g);
    return 'Goal changed: ' + goalText(g) + (c.first === true && i > 0 ? ', now first' : '');
  },
  raise_goal(s, c) {
    const i = s.goals.findIndex(x => x.id === c.id);
    if (i < 1) return;
    s.goals.splice(i - 1, 0, s.goals.splice(i, 1)[0]);
    return 'Goals reordered';
  },
  remove_goal(s, c) {
    const g = s.goals.find(x => x.id === c.id);
    if (!g) return;
    s.goals = s.goals.filter(x => x !== g);
    return 'Goal removed: ' + goalText(g);
  },
  add_event(s, c, x) {
    const a = toMin(c.start), b = toMin(c.end);
    if (!x.open(c.date) || a == null || b == null || b <= a || s.events.length > 500) return;
    const e = { id: newId('e'), title: String(c.title || 'Busy').trim().slice(0, 80) || 'Busy', date: c.date, start: a, end: b, draining: c.draining === true };
    s.events.push(e);
    if (c.away === true) s.away = { ...s.away, [titleKey(e.title)]: true };
    return `Added to ${dayName(e.date, x.today)}: ${e.title}, ${hm(a)} to ${hm(b)}`;
  },
  // Work, lectures or anything else at the same time every week. Each week's one can still be ignored or marked by itself, like a calendar event.
  add_routine(s, c) {
    const a = toMin(c.start), b = toMin(c.end), days = [...new Set(Array.isArray(c.days) ? c.days : [])].filter(d => Number.isInteger(d) && d >= 0 && d < 7).sort();
    if (!days.length || a == null || b == null || b <= a || (s.routine ??= []).length >= 40) return;
    const e = { id: newId('r'), title: String(c.title || 'Busy').trim().slice(0, 80) || 'Busy', days, start: a, end: b, draining: c.draining === true };
    s.routine.push(e);
    if (c.away === true) s.away = { ...s.away, [titleKey(e.title)]: true };
    return `Every week: ${e.title}, ${hm(a)} to ${hm(b)}`;
  },
  remove_routine(s, c) {
    const e = s.routine?.find(e => e.id === c.id);
    if (!e) return;
    s.routine = s.routine.filter(x => x !== e);
    for (const k of Object.keys(s.marks)) if (k.startsWith(e.id + '@')) delete s.marks[k];
    return `No longer every week: ${e.title}`;
  },
  // Events the rider typed in are deleted. Events from a linked calendar are only ignored here, never changed there.
  remove_event(s, c, x) {
    const own = s.events.find(e => e.id === c.id);
    if (own) { s.events = s.events.filter(e => e !== own); return `Removed from ${dayName(own.date, x.today)}: ${own.title}`; }
    const e = x.calendar.find(e => e.id === c.id);
    if (!e) return;
    s.marks[e.id] = { ...s.marks[e.id], ignore: true, date: e.date };
    return `Ignoring on ${dayName(e.date, x.today)}: ${e.title}`;
  },
  restore_events(s, c) {
    const ids = Object.keys(s.marks).filter(k => s.marks[k].date === c.date && s.marks[k].ignore);
    ids.forEach(k => { delete s.marks[k].ignore; if (!s.marks[k].draining) delete s.marks[k]; });
    return ids.length ? 'Ignored events are back' : undefined;
  },
  mark_event(s, c, x) {
    if (typeof c.draining !== 'boolean') return;
    const own = s.events.find(e => e.id === c.id), e = own ?? x.calendar.find(e => e.id === c.id);
    if (!e) return;
    if (own) own.draining = c.draining;
    else if (c.draining || e.repeat) s.marks[e.id] = { ...s.marks[e.id], draining: c.draining, date: e.date };
    else delete s.marks[e.id];
    return `${e.title} ${c.draining ? 'marked as draining' : 'is no longer marked as draining'}`;
  },
  // Kept by name, so a lecture or a shift only has to be marked once.
  mark_away(s, c, x) {
    const e = typeof c.away === 'boolean' && (s.events.find(e => e.id === c.id) ?? x.calendar.find(e => e.id === c.id));
    if (!e) return;
    s.away = Object.fromEntries(Object.entries({ ...s.away, [titleKey(e.title)]: c.away }).slice(-300));
    return `${e.title} is ${c.away ? 'away from home' : 'at home'}`;
  },
  set_session(s, c, x) {
    if (!x.open(c.date) || !Object.hasOwn(KINDS, c.kind) || KINDS[c.kind].fixed) return;
    const min = c.kind === 'rest' ? 0 : clamp(Math.round((number(c.minutes) || KINDS[c.kind].min) / 5) * 5, 20, 420), st = toMin(c.start);
    s.locks[c.date] = { kind: c.kind, min, ...(st != null && min ? { start: Math.round(st / 15) * 15 } : {}) };
    return `${dayName(c.date, x.today)} fixed: ${KINDS[c.kind].name}${min ? ', ' + dur(min) : ''}${st != null && min ? ' at ' + hm(s.locks[c.date].start) : ''}`;
  },
  free_day(s, c, x) {
    if (!x.open(c.date) || !s.locks[c.date]) return;
    delete s.locks[c.date];
    return `${dayName(c.date, x.today)} is open to planning again`;
  },
  skip_strength(s, c, x) { if (!x.open(c.date)) return; s.skips[c.date] = true; return `No strength on ${dayName(c.date, x.today)}`; },
  allow_strength(s, c) { if (!s.skips[c.date]) return; delete s.skips[c.date]; return 'Strength can be planned there again'; },
  checkin(s, c, x) {
    const k = { ...s.checks[x.today] }, sleep = number(c.sleep);
    let hit = false;
    for (const f of ['sleep', 'hrv', 'legs']) if (c[f] === null && k[f] != null) { delete k[f]; hit = true; } // taken back
    if (sleep != null) { k.sleep = clamp(sleep, 0, 14); hit = true; }
    if (HRV.includes(c.hrv)) { k.hrv = c.hrv; hit = true; }
    if (LEGS.includes(c.legs)) { k.legs = c.legs; hit = true; }
    if (!hit) return;
    if (k.from) k.from = Object.fromEntries(Object.entries(k.from).filter(([f]) => k[f] === s.checks[x.today][f])); // a new answer is the rider's own
    if (['sleep', 'hrv', 'legs'].some(f => k[f] != null)) s.checks[x.today] = k; else delete s.checks[x.today];
    return 'This morning’s check-in updated';
  },
  clear_checkin(s, c, x) { if (s.checks[x.today]) { delete s.checks[x.today]; return 'Check-in cleared'; } },
  profile(s, c, x) {
    const p = s.profile, was = JSON.stringify(p), old = { ...p };
    const ftp = p.ftp;
    if (c.ftp === null) p.ftp = null; else if (number(c.ftp)) p.ftp = clamp(Math.round(number(c.ftp)), 80, 500);
    if (p.ftp !== ftp) delete p.ftpFrom; // a number the rider typed is their own
    if (c.maxHr === null) p.maxHr = null; else if (number(c.maxHr)) p.maxHr = clamp(Math.round(number(c.maxHr)), 120, 230);
    for (const f of ['power', 'trainer', 'indoors', 'dark', 'cycleIn', 'hrv']) if (typeof c[f] === 'boolean') p[f] = c[f];
    if (c.level === null) p.level = p.levelFrom = null; else if (typeof c.level === 'string' && Object.hasOwn(LEVELS, c.level) && c.level !== p.level) { p.level = c.level; p.levelFrom = x.today; }
    if (['any', 'morning', 'evening'].includes(c.prefer)) p.prefer = c.prefer;
    if (['none', 'light', 'any'].includes(c.wet)) p.wet = c.wet;
    if (number(c.indoorMax)) p.indoorMax = clamp(Math.round(number(c.indoorMax) / 15) * 15, 60, 300);
    if (c.weekdayMax === null || number(c.weekdayMax) === 0) p.weekdayMax = null; else if ([45, 60, 90].includes(number(c.weekdayMax))) p.weekdayMax = number(c.weekdayMax);
    if (c.travel === null || number(c.travel) === 0) p.travel = null; else if (number(c.travel)) p.travel = clamp(Math.round(number(c.travel)), 5, 180);
    const a = toMin(c.earliest) ?? p.earliest, b = toMin(c.latest) ?? p.latest;
    if (b - a >= 60) { p.earliest = a; p.latest = b; }
    if (c.lat === null) { p.lat = p.lon = null; p.place = ''; }
    if (number(c.lat) != null && number(c.lon) != null && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180) { p.lat = number(c.lat); p.lon = number(c.lon); p.place = String(c.place ?? '').slice(0, 120); }
    if (c.hrv === false && s.checks[x.today]?.hrv) ops.checkin(s, { hrv: null }, x);
    if (p.from) p.from = Object.fromEntries(Object.entries(p.from).filter(([k]) => p[k] === old[k])); // the same goes for these
    return JSON.stringify(p) === was ? undefined : 'Your details updated';
  },
  finish_setup(s) { s.setup = true; return 'Setup finished'; },
};
export const AI_OPS = ['add_goal', 'update_goal', 'remove_goal', 'add_event', 'remove_event', 'mark_event', 'set_session', 'free_day', 'skip_strength', 'checkin', 'profile'];

// ctx: { today, calendar: [linked calendar events with id, title, date] }
export function applyChanges(state, changes, ctx, allowed = Object.keys(ops)) {
  const s = structuredClone(state), notes = [];
  const x = { ...ctx, open: d => !!parseDate(d) && d >= ctx.today };
  for (const c of Array.isArray(changes) ? changes.slice(0, 30) : []) {
    if (!c || typeof c !== 'object' || !allowed.includes(c.op)) continue;
    const note = ops[c.op](s, c, x);
    if (note) notes.push(cap(note));
  }
  return { state: s, notes, count: notes.length };
}
