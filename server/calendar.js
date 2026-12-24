// Calendars by ICS: a subscription link (Outlook, Google, Apple) or an uploaded file.
import { createHash } from 'node:crypto';
import ical from 'node-ical';
import { addDays, iso, parseDate } from '../shared/engine.js';
import { UserError } from './errors.js';
import { isOurs } from './files.js';

const MAX = 15e6, STALE = 30 * 60e3;
const parsed = new Map(); // feed id -> { fetched, data }

export function checkIcs(text) {
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new UserError('That isn’t a calendar file or link. Use the ICS link, not the HTML one.');
  try { ical.sync.parseICS(text); } catch { throw new UserError('That calendar couldn’t be read.'); }
  return text;
}

export async function download(link) {
  let url;
  try { url = new URL(link.trim().replace(/^webcals?:/i, 'https:')); } catch { throw new UserError('That link isn’t valid.'); }
  // The links people most often copy by mistake.
  if (url.hostname === 'calendar.google.com' && !url.pathname.startsWith('/calendar/ical/')) throw new UserError('That is Google’s web page link. Use the “Secret address in iCal format” from the calendar’s settings.');
  if (/(^|\.)(outlook\.(office365|office|live)\.com|outlook\.cloud\.microsoft)$/.test(url.hostname)) url.pathname = url.pathname.replace(/\.html$/i, '.ics');
  if (url.protocol !== 'https:') throw new UserError('Use a link that starts with https:// or webcal://.');
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(20e3), headers: { Accept: 'text/calendar, */*' } }); } catch { throw new UserError('The calendar didn’t answer. Check the link and your connection.', 502); }
  if (!res.ok) throw new UserError(`The calendar refused the request (${res.status}). The link may have expired.`, 502);
  let size = 0; const parts = [];
  for await (const part of res.body) { size += part.length; if (size > MAX) throw new UserError('That calendar is too large.'); parts.push(part); }
  return { url: url.href, ics: checkIcs(Buffer.concat(parts).toString('utf8')) };
}

export async function refresh(store, { force = false } = {}) {
  await Promise.all(store.feeds().filter(f => f.url && (force || Date.now() - f.fetched > STALE)).map(async f => {
    try { store.refreshFeed(f.id, (await download(f.url)).ics); } catch (e) { store.failFeed(f.id, e instanceof UserError ? e.message : 'This calendar couldn’t be updated.'); }
  }));
}

const text = (v, most = 120) => String((v && typeof v === 'object' ? v.val : v) ?? '').trim().slice(0, most);
// Whether an event looks like somewhere to travel to. The plan only gets the answer. The place stays in the stored copy of the calendar.
const ONLINE = /https?:|\b(online|virtual|remote|teams|zoom|webex|skype|google meet|phone|call|home|tbc|tba|n\/a)\b/i;
export const isAway = place => { const p = text(place); return !!p && !ONLINE.test(p); };
function busy(e) {
  const ms = String(e['MICROSOFT-CDO-BUSYSTATUS'] ?? e['microsoft-cdo-busystatus'] ?? '').toUpperCase();
  return e.status !== 'CANCELLED' && e.transparency !== 'TRANSPARENT' && ms !== 'FREE';
}

// Events on each of the given dates, as minutes after midnight on that date.
export function eventsFor(store, dates) {
  const out = Object.fromEntries(dates.map(d => [d, []]));
  const from = parseDate(dates[0]), to = new Date(parseDate(addDays(dates.at(-1), 1)) - 1);
  for (const feed of store.feeds()) {
    let hit = parsed.get(feed.id);
    if (hit?.fetched !== feed.fetched) { hit = { fetched: feed.fetched, data: ical.sync.parseICS(feed.ics) }; parsed.set(feed.id, hit); }
    for (const e of Object.values(hit.data)) {
      if (e?.type !== 'VEVENT' || !e.start || isOurs(e.uid, text(e.description, 4000))) continue; // sessions sent out from here aren't commitments
      let list;
      try { list = ical.expandRecurringEvent(e, { from, to, expandOngoing: true }); } catch { continue; }
      for (const x of list) {
        const src = x.event ?? e;
        if (!busy(src)) continue;
        const start = new Date(x.start), end = new Date(x.end ?? x.start), allDay = !!x.isFullDay;
        for (const date of dates) {
          const a = parseDate(date), b = parseDate(addDays(date, 1));
          if (!(start < b && (end > a || +start === +end && start >= a))) continue;
          const mins = t => t.getHours() * 60 + t.getMinutes();
          const s = allDay ? 0 : start < a ? 0 : mins(start), f = allDay ? 0 : end >= b ? 1440 : mins(end);
          if (!allDay && f <= s) continue;
          const title = text(x.summary ?? src.summary) || 'Busy';
          out[date].push({ id: 'c' + createHash('sha1').update([feed.id, e.uid, iso(start), date, s].join('|')).digest('hex').slice(0, 14), title, start: s, end: f, allDay, away: !allDay && isAway(src.location), calendar: feed.name });
        }
      }
    }
  }
  return out;
}
