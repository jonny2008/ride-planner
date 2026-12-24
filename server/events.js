// Commitments from this device's own calendars and, while two devices are linked, the other one's.
import * as calendar from './calendar.js';
import { addDays, mondayOf, titleKey } from '../shared/engine.js';

const AHEAD = 35; // days of commitments passed across, from this Monday
const KEY = 'peer:events';
const twinKey = e => [titleKey(e.title), e.start, e.end, !!e.allDay].join('|');

export function eventsFor(store, dates) {
  const own = calendar.eventsFor(store, dates), other = store.getDoc(KEY, null);
  if (!other) return own;
  const out = {};
  for (const d of dates) {
    // The same lecture is often in both. It counts once, under one name on both devices, so marking it on one marks it on the other.
    const rest = new Map((other.days[d] ?? []).map(e => [twinKey(e), e]));
    out[d] = own[d].map(e => { const t = rest.get(twinKey(e)); if (!t) return e; rest.delete(twinKey(e)); return { ...e, id: e.id < t.id ? e.id : t.id, away: !!e.away || !!t.away }; });
    for (const e of rest.values()) out[d].push({ ...e, calendar: `${e.calendar}, from your ${other.from}` });
  }
  return out;
}
const window = today => Array.from({ length: AHEAD }, (_, i) => addDays(mondayOf(today), i));
// Where an event happens never leaves the device, only whether it is away from home.
export const toShare = (store, today) => Object.fromEntries(Object.entries(calendar.eventsFor(store, window(today))).filter(([, l]) => l.length).map(([d, l]) => [d, l.map(({ id, title, start, end, allDay, away, calendar: name }) => ({ id, title, start, end, allDay: !!allDay, away: !!away, calendar: name }))]));
export const forget = store => store.setDoc(KEY, null);
export function keep(store, days, from, today) {
  store.setDoc(KEY, { from, days });
  // An event marked before both devices knew they shared it moves to the name they now both use.
  const own = calendar.eventsFor(store, window(today)), s = store.state(), marks = { ...s.marks }; let moved = false;
  for (const [d, l] of Object.entries(own)) for (const e of l) {
    const t = (days[d] ?? []).find(x => twinKey(x) === twinKey(e)); if (!t || t.id === e.id) continue;
    const [name, old] = e.id < t.id ? [e.id, t.id] : [t.id, e.id];
    if (marks[old]) { marks[name] = { ...marks[old], ...marks[name] }; delete marks[old]; moved = true; }
  }
  if (moved) store.save({ ...s, marks }, { undoable: false });
}
