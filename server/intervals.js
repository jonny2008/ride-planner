// intervals.icu, with the rider's personal API key. Reads rides, and sends planned sessions to its calendar,
// from where it can pass them on to Garmin, Wahoo and others.
import { KINDS, addDays, hm } from '../shared/engine.js';
import { UserError } from './errors.js';
import { json, num, request } from './http.js';
import { isBike } from './rides.js';

const NAME = 'intervals.icu', base = () => (process.env.RIDE_PLANNER_INTERVALS_URL ?? 'https://intervals.icu/api/v1') + '/athlete/0';
const auth = key => ({ Authorization: 'Basic ' + Buffer.from('API_KEY:' + key).toString('base64'), Accept: 'application/json' });

// intervals.icu collects from many services, and their rules travel with the data.
// Strava bans AI use. Garmin doesn't want its data passed on to other apps, so it is read from Garmin itself.
const REFUSED = /strava|garmin/i;
// Rides from these may shape the plan but never go to an AI (see sources.js).
export const PLAN_ONLY = /wahoo|whoop|oura/i;

export function readActivities(list) {
  let left = 0;
  const rides = (Array.isArray(list) ? list : []).map(a => {
    const from = String(a?.source ?? ''), start = String(a?.start_date_local ?? '').slice(0, 16), sec = num(a?.moving_time) || num(a?.elapsed_time);
    if (!from || REFUSED.test(from) || a._note) { left++; return null; } // without a source its rules are unknown
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start) || !sec || a.id == null) return null;
    return {
      source: 'intervals', via: from, ext: String(a.id), start, name: String(a.name || 'Activity').slice(0, 120), sport: String(a.type ?? ''), bike: isBike(a.type), min: Math.max(1, Math.round(sec / 60)),
      km: num(a.distance) ? +(a.distance / 1000).toFixed(1) : null, np: num(a.icu_weighted_avg_watts) || null, hr: num(a.average_heartrate) || null, tss: num(a.icu_training_load) || null,
    };
  }).filter(Boolean);
  return { rides, left };
}

export const check = async key => { await json(NAME, base(), { headers: auth(key) }); };
// Sleep and HRV are not read: intervals.icu doesn't say which service they came from, so their rules can't be followed.
export async function sync({ store, today, first }) {
  const list = await json(NAME, `${base()}/activities?oldest=${addDays(today, first ? -180 : -7)}&newest=${today}`, { headers: auth(store.secrets().intervals) });
  const { rides, left } = readActivities(list);
  return { rides, left };
}

// intervals.icu's own workout text. Ranges matter outdoors: with one exact number a Garmin complains all the time.
export function workoutText(day) {
  return day.segments.map(([m, p]) => `- ${m}m ${p > 80 ? `${p - 3}-${p + 3}` : `${Math.max(40, p - 8)}-${p + 7}`}%`).join('\n');
}
const idOf = date => 'ride-planner-' + date;
export function events(days) {
  return days.filter(d => !d.past && !d.fixed && d.segments.length).map(d => ({
    category: 'WORKOUT', type: 'Ride', external_id: idOf(d.date), start_date_local: `${d.date}T${d.start == null ? '00:00' : hm(d.start)}:00`,
    name: KINDS[d.kind].name, description: workoutText(d),
  }));
}
// Replaces only the sessions this app put there. Everything else in that calendar is left alone.
export async function send(key, days) {
  if (!key) throw new UserError('Connect intervals.icu in Settings first.');
  const put = events(days), keep = new Set(put.map(e => e.external_id)), gone = days.filter(d => !d.past && !keep.has(idOf(d.date))).map(d => ({ external_id: idOf(d.date) }));
  const headers = { ...auth(key), 'Content-Type': 'application/json' };
  if (put.length) await request(NAME, `${base()}/events/bulk?upsert=true`, { method: 'POST', headers, body: JSON.stringify(put) });
  if (gone.length) await request(NAME, `${base()}/events/bulk-delete`, { method: 'PUT', headers, body: JSON.stringify(gone) });
  return put.length;
}
