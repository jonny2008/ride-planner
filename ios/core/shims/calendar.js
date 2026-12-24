// Commitments come from the iPhone's own calendar, which already has every account the rider added to the phone.
import { addDays, iso, parseDate } from '../../../shared/engine.js';
import { UserError } from '../../../server/errors.js';

const no = () => { throw new UserError('Add the calendar to your iPhone instead, in Settings, Apps, Calendar.'); };
export const checkIcs = no, download = async () => no(), refresh = async () => {};

let read = {};
export const forgetCalendar = () => { read = {}; };
// A short name for an event that stays the same between launches.
const mark = s => { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15; } return [a, b].map(n => (n >>> 0).toString(16).padStart(8, '0')).join(''); };

export function eventsFor(store, dates) {
  const out = Object.fromEntries(dates.map(d => [d, []])), from = +parseDate(dates[0]), to = +parseDate(addDays(dates.at(-1), 1));
  const list = read[from + '-' + to] ??= JSON.parse(host.events(from, to));
  for (const e of list) for (const date of dates) {
    const a = parseDate(date), b = parseDate(addDays(date, 1)), start = new Date(e.start), end = new Date(e.end);
    if (!(start < b && (end > a || +start === +end && start >= a))) continue;
    const mins = t => t.getHours() * 60 + t.getMinutes(), s = e.allDay || start < a ? 0 : mins(start), f = e.allDay ? 0 : end >= b ? 1440 : mins(end);
    if (!e.allDay && f <= s) continue;
    out[date].push({ id: 'c' + mark([e.id, iso(start), date, s].join('|')), title: String(e.title || 'Busy').trim().slice(0, 120) || 'Busy', start: s, end: f, allDay: e.allDay, away: !e.allDay && !!e.away, calendar: e.calendar });
  }
  return out;
}
