// Polar AccessLink, with a client the rider makes for themselves at admin.polaraccesslink.com.
// Polar only hands over rides uploaded after connecting, and the last 28 days of sleep.
import { randomUUID } from 'node:crypto';
import { json, num, request } from './http.js';
import { isBike, readFit } from './rides.js';

const NAME = 'Polar', base = () => process.env.RIDE_PLANNER_POLAR_URL ?? 'https://www.polaraccesslink.com';
export const oauth = { authorize: 'https://flow.polar.com/oauth2/authorization', get token() { return process.env.RIDE_PLANNER_POLAR_URL ? base() + '/token' : 'https://polarremote.com/v2/oauth2/token'; }, scope: 'accesslink.read_all', basic: true };
const auth = t => ({ Authorization: 'Bearer ' + t.access, Accept: 'application/json' });

// Polar needs the rider registered with their own client once. 409 means that has already happened.
export const connected = t => request(NAME, base() + '/v3/users', { method: 'POST', okay: [409], headers: { ...auth(t), 'Content-Type': 'application/json' }, body: JSON.stringify({ 'member-id': randomUUID() }) });
export const disconnect = t => t.user && request(NAME, `${base()}/v3/users/${encodeURIComponent(t.user)}`, { method: 'DELETE', okay: [404], headers: auth(t), signal: AbortSignal.timeout(8e3) });

export const minutes = iso => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(iso ?? ''); return m ? (+m[1] || 0) * 60 + (+m[2] || 0) + (+m[3] || 0) / 60 : 0; };
export const readExercises = list => (Array.isArray(list) ? list : list?.exercises ?? []).map(x => {
  const sport = String(x.detailed_sport_info ?? x.sport ?? ''), start = String(x.start_time ?? '').slice(0, 16), min = minutes(x.duration);
  if (!x.id || !min || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start)) return null;
  const bike = isBike(sport);
  return { source: 'polar', ext: String(x.id), start, name: bike ? 'Ride from Polar' : 'Activity from Polar', sport, bike, min: Math.max(1, Math.round(min)), km: num(x.distance) ? +(x.distance / 1000).toFixed(1) : null, hr: num(x.heart_rate?.average) || null, np: null };
}).filter(Boolean);
export const readNights = v => (v?.nights ?? []).map(n => ({ date: String(n.date).slice(0, 10), sleep: +(((num(n.light_sleep) ?? 0) + (num(n.deep_sleep) ?? 0) + (num(n.rem_sleep) ?? 0) + (num(n.unrecognized_sleep_stage) ?? 0)) / 3600).toFixed(1) })).filter(n => n.sleep);
export const readHrv = v => (v?.recharges ?? []).map(n => ({ date: String(n.date).slice(0, 10), ms: num(n.heart_rate_variability_avg) })).filter(n => n.ms);

export async function sync({ store }) {
  const t = store.secrets().polar, headers = auth(t), okay = [204, 404], get = p => json(NAME, base() + p, { headers, okay });
  const [list, nights, hrv] = await Promise.all([get('/v3/exercises'), get('/v3/users/sleep'), get('/v3/users/nightly-recharge')]);
  const rides = readExercises(list);
  for (const r of rides) if (r.bike && !store.hasRide('polar', r.ext)) { // the list has no power, the file does
    try { const f = await readFit(Buffer.from(await (await request(NAME, `${base()}/v3/exercises/${encodeURIComponent(r.ext)}/fit`, { headers: { ...headers, Accept: '*/*' } })).arrayBuffer())); r.np = f.np; r.best20 = f.best20; } catch { /* the summary is enough */ }
  }
  return { rides, nights: readNights(nights), hrv: readHrv(hrv) };
}
