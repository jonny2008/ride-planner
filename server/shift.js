// Notices when a linked calendar has changed since the rider last looked, and works out what that moved.
// The calendar as the rider last saw it is kept for this week and the next. The plan is made with that and with the calendar as it is now,
// so what is reported is exactly what the calendar did, and never the weather or a check-in. The earlier plan is also what the new one tries to keep.
// Linked devices share what was seen (link.js), so both make the same week and news read on one isn't told again on the other.
import * as E from '../shared/engine.js';
import { eventsFor } from './events.js';
import { mergeOrigins, source } from './sources.js';

const DOC = 'calendar:seen';
const datesOf = monday => Array.from({ length: 7 }, (_, i) => E.addDays(monday, i));
const print = list => JSON.stringify(list.map(e => [e.id, e.end, !!e.away]).sort());
const slim = list => list.map(({ id, title, start, end, allDay, away }) => ({ id, title, start, end, allDay, away }));

// What the plan needs to know about a week: nothing new, or the calendar the rider last saw.
export function before(store, monday, today) {
  const seen = store.getDoc(DOC, {})[monday]; if (!seen) return {};
  const now = eventsFor(store, datesOf(monday)), changed = datesOf(monday).filter(d => d >= today && print(seen.events[d] ?? []) !== print(now[d]));
  return { settled: seen.settled, linked: changed.length ? { ...now, ...Object.fromEntries(changed.map(d => [d, seen.events[d] ?? []])) } : null };
}
// The rider has now seen this week. `settled` is the plan to stay close to, when there is one, and `from` the services that may have shaped it.
export function look(store, monday, today, settled, from) {
  const all = store.getDoc(DOC, {}), events = Object.fromEntries(Object.entries(eventsFor(store, datesOf(monday))).map(([d, l]) => [d, slim(l)]));
  store.setDoc(DOC, Object.fromEntries(Object.entries({ ...all, [monday]: { events, settled: settled ?? all[monday]?.settled ?? null, from: mergeOrigins(settled ? from : null, all[monday]?.from), at: Date.now() } }).filter(([m]) => m >= E.mondayOf(today))));
}
export const looked = (store, monday) => !!store.getDoc(DOC, {})[monday];
// After the rider adds or removes a calendar, or brings back their data, there is nothing to compare with.
export const forget = store => store.setDoc(DOC, { cleared: Date.now() });
export const seen = store => store.getDoc(DOC, {});
export const origins = store => mergeOrigins(...Object.values(seen(store)).map(w => w?.from));
// Only the weeks shaped by nothing but the given services.
export const only = (all, ids) => Object.fromEntries(Object.entries(all).filter(([, w]) => !w?.from?.some(o => source(o.source) && !ids.includes(o.source))));
// Takes in what was seen on the other device. For each week the later look counts, and one from before a device started afresh doesn't.
export function join(store, theirs) {
  const mine = seen(store), cleared = Math.max(mine.cleared ?? 0, theirs.cleared ?? 0), out = cleared ? { cleared } : {};
  for (const all of [mine, theirs]) for (const [m, w] of Object.entries(all)) if (E.parseDate(m) && w?.events && (w.at ?? 0) > Math.max(cleared, out[m]?.at ?? -1)) out[m] = w;
  store.setDoc(DOC, out);
  return JSON.stringify(out) !== JSON.stringify(mine);
}

const day = d => E.DAYS[(E.parseDate(d).getDay() + 6) % 7], span = e => e.allDay ? 'all day' : `${E.hm(e.start)} to ${e.end === 1440 ? 'midnight' : E.hm(e.end)}`;
export function story(store, monday, was) {
  const now = eventsFor(store, datesOf(monday)), flat = o => Object.entries(o).flatMap(([date, l]) => l.map(e => ({ ...e, date })));
  const a = flat(was), b = flat(now), key = e => `${e.id} ${e.end}`, same = e => [e.title, e.date, e.start, e.end].join('|'); // an event can get another id when a second device has it too
  const had = new Set(a.flatMap(e => [key(e), same(e)])), has = new Set(b.flatMap(e => [key(e), same(e)])), known = (all, e) => all.has(key(e)) || all.has(same(e));
  const gone = a.filter(e => !known(has, e)), out = [];
  for (const e of b.filter(e => !known(had, e))) {
    const i = gone.findIndex(g => g.title === e.title), g = i < 0 ? null : gone.splice(i, 1)[0];
    out.push(!g ? `${e.title} is new on ${day(e.date)}, ${span(e)}` : g.date === e.date ? `${e.title} on ${day(e.date)} is now ${span(e)}` : `${e.title} moved from ${day(g.date)} to ${day(e.date)}, ${span(e)}`);
  }
  for (const g of gone) out.push(`${g.title} on ${day(g.date)} is off`);
  return out;
}
