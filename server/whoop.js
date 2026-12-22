// WHOOP sleep and HRV, with an app the rider makes for themselves at developer.whoop.com.
// WHOOP asks apps not to keep permanent copies, so only the 60 nights the app shows are kept.
import { addDays, iso } from '../shared/engine.js';
import { json, num } from './http.js';
import { token } from './oauth.js';

const NAME = 'WHOOP', base = () => process.env.RIDE_PLANNER_WHOOP_URL ?? 'https://api.prod.whoop.com';
export const KEEP = 60;
export const oauth = { authorize: 'https://api.prod.whoop.com/oauth/oauth2/auth', get token() { return base() + '/oauth/oauth2/token'; }, scope: 'offline read:recovery read:sleep' };

// The night belongs to the day the rider woke up, on the clock where they slept.
const wokeOn = s => { const z = /^([+-])(\d\d):?(\d\d)$/.exec(s.timezone_offset ?? ''), end = Date.parse(s.end); return isNaN(end) ? null : z ? new Date(end + (z[1] === '-' ? -1 : 1) * (z[2] * 60 + +z[3]) * 6e4).toISOString().slice(0, 10) : iso(new Date(end)); };
export function readNights(sleeps, recoveries) {
  const hrv = new Map(recoveries.filter(r => r?.score_state === 'SCORED').map(r => [r.sleep_id, num(r.score?.hrv_rmssd_milli)])), out = {};
  for (const s of sleeps) {
    const g = s?.score_state === 'SCORED' && !s.nap && s.score?.stage_summary, date = g && wokeOn(s);
    if (!date) continue;
    const sleep = +(((num(g.total_light_sleep_time_milli) ?? 0) + (num(g.total_slow_wave_sleep_time_milli) ?? 0) + (num(g.total_rem_sleep_time_milli) ?? 0)) / 36e5).toFixed(1), ms = hrv.get(s.id);
    if (sleep > (out[date]?.sleep ?? 0)) out[date] = { date, sleep, ms: ms ? Math.round(ms) : null };
  }
  return Object.values(out);
}

export async function sync({ store, today, first }) {
  let t = store.secrets().whoop;
  if (t.refresh && t.until < Date.now() + 6e4) { // each refresh ends the old token, so save the new one before using it
    t = { client: t.client, secret: t.secret, ...await token(NAME, oauth, t, { grant_type: 'refresh_token', refresh_token: t.refresh, scope: 'offline' }) };
    store.setSecret('whoop', t);
  }
  const from = new Date(addDays(today, first ? -KEEP : -7) + 'T00:00:00Z').toISOString();
  const all = async path => {
    const out = []; let next = '';
    for (let i = 0; i < 12; i++) {
      const page = await json(NAME, `${base()}/developer/v2/${path}?${new URLSearchParams({ limit: 25, start: from, ...(next ? { nextToken: next } : {}) })}`, { headers: { Authorization: 'Bearer ' + t.access, Accept: 'application/json' } });
      out.push(...(page?.records ?? [])); next = page?.next_token;
      if (!next) break;
    }
    return out;
  };
  const nights = readNights(await all('activity/sleep'), await all('recovery'));
  return { nights, hrv: nights.filter(n => n.ms) };
}
