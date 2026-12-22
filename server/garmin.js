// Garmin's official Personal API: a key the rider makes for themselves, reading only their own data.
// Paths follow Garmin's own open source client (garmin-connect-personal-api-python 1.1.0).
// Garmin does not publish response examples outside its developer pages, so fields are read defensively.
import { addDays } from '../shared/engine.js';
import { UserError } from './errors.js';
import { isBike } from './rides.js';

const BASE = (process.env.GARMIN_PERSONAL_API_BASE_URL ?? 'https://personal.connectapi.garmin.com').replace(/\/$/, '');
const TOKEN = '/personalapitoken-service/personal-api/personal-api-key/token';
const num = v => v != null && Number.isFinite(+v) ? +v : null;

async function call(path, auth, method = 'GET') {
  let res;
  try { res = await fetch(BASE + path, { method, headers: { Accept: method === 'POST' ? '*/*' : 'application/json', Authorization: auth }, signal: AbortSignal.timeout(30e3) }); } catch { throw new UserError('Garmin didn’t answer. Try again in a few minutes.', 502); }
  if (res.status === 401 || res.status === 403) throw new UserError('Garmin didn’t accept the key. It may have expired, so make a new one.', 401, 'garmin_auth');
  if (res.status === 429) throw new UserError('Garmin asked for a pause. Try again later.', 429);
  if (!res.ok) throw new UserError(`Garmin returned an error (${res.status}).`, 502);
  return res.text();
}
const json = (path, token) => call(path, 'Bearer ' + token).then(t => t ? JSON.parse(t) : null);

let cached = null;
async function token(key) {
  if (cached?.key === key && cached.until > Date.now()) return cached.token;
  const value = (await call(TOKEN, 'ApiKey ' + key, 'POST')).trim();
  let exp;
  try { exp = JSON.parse(Buffer.from(value.split('.')[1], 'base64url')).exp * 1000; } catch { throw new UserError('Garmin sent an unexpected answer when signing in.', 502); }
  cached = { key, token: value, until: exp - 36e5 };
  return value;
}

// Every object in an answer that carries a calendar date, wherever Garmin nests it.
function dated(v, out = []) {
  if (Array.isArray(v)) v.forEach(x => dated(x, out));
  else if (v && typeof v === 'object') { if (typeof v.calendarDate === 'string') out.push(v); Object.values(v).forEach(x => x && typeof x === 'object' && dated(x, out)); }
  return out;
}
export const readSleep = v => dated(v).map(x => ({ date: x.calendarDate.slice(0, 10), sleep: num(x.sleepTimeSeconds ?? x.totalSleepSeconds ?? x.totalSleepTimeInSeconds) })).filter(x => x.sleep).map(x => ({ ...x, sleep: +(x.sleep / 3600).toFixed(1) }));
export const readHrv = v => dated(v).map(x => ({ date: x.calendarDate.slice(0, 10), ms: num(x.lastNightAvg), hrv: { BALANCED: 'balanced', UNBALANCED: 'unbalanced', LOW: 'low', POOR: 'low' }[String(x.status ?? '').toUpperCase()] })).filter(x => x.hrv || x.ms);
export function readActivities(v) {
  const list = Array.isArray(v) ? v : v?.activityList ?? v?.activities ?? [];
  return list.map(a => {
    const s = a.summaryDTO ?? a, sport = a.activityType?.typeKey ?? a.activityTypeDTO?.typeKey ?? '', start = String(a.startTimeLocal ?? s.startTimeLocal ?? '').replace(' ', 'T').slice(0, 16), sec = num(s.movingDuration) || num(s.duration);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start) || !sec || a.activityId == null) return null;
    return {
      source: 'garmin', ext: String(a.activityId), start, name: String(a.activityName ?? 'Activity').slice(0, 120), sport, bike: isBike(sport), min: Math.max(1, Math.round(sec / 60)),
      km: num(s.distance) ? +(s.distance / 1000).toFixed(1) : null, np: num(s.normPower ?? s.normalizedPower) || null, hr: num(s.averageHR ?? s.averageHr) || null, tss: num(s.trainingStressScore) || null, best20: num(s.maxAvgPower_1200 ?? s.max20MinPower) || null,
    };
  }).filter(Boolean);
}

export async function sync(store, key, today) {
  if (!key) throw new UserError('Add your Garmin key in Settings first.');
  const t = await token(key), last = store.getDoc('garmin', {}), from = addDays(today, last.ok ? -7 : -180);
  const nights = [], hrvs = [];
  for (const [a, b] of last.ok ? [[-7, 0]] : [[-27, 0], [-55, -28], [-83, -56]]) { // Garmin answers up to about a month at a time
    nights.push(...readSleep(await json(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${addDays(today, a)}&endDate=${addDays(today, b)}`, t)));
    hrvs.push(...readHrv(await json(`/hrv-service/hrv/daily/${addDays(today, a)}/${addDays(today, b)}`, t)));
  }
  nights.forEach(x => store.setWellness(x.date, x)); hrvs.forEach(x => store.setWellness(x.date, x));
  let rides = 0;
  for (let start = 0; start < 1000; start += 50) {
    const page = await json(`/activitylist-service/activities/search/activities?start=${start}&limit=50&startDate=${from}&endDate=${today}`, t);
    const list = readActivities(page);
    for (const r of list) if (store.addRide(r).added) rides++;
    if ((Array.isArray(page) ? page : page?.activityList ?? page?.activities ?? []).length < 50) break;
  }
  const result = { ok: Date.now(), tried: Date.now(), nights: nights.length, hrv: hrvs.length, rides, error: null };
  store.setDoc('garmin', result);
  return result;
}
