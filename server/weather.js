// Forecast and town search from Open-Meteo. No key needed; free for non-commercial use, with credit shown in the app.
import { UserError } from './errors.js';
const cache = new Map();

export async function forecast({ lat, lon }) {
  if (lat == null || lon == null) return null;
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.days ? 3 * 36e5 : 5 * 6e4)) return hit.days;
  let days = null;
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&daily=precipitation_sum,precipitation_hours,temperature_2m_max,temperature_2m_min&hourly=precipitation,temperature_2m,wind_gusts_10m,weather_code&forecast_days=14&timezone=auto`, { signal: AbortSignal.timeout(6e3) });
    if (res.ok) days = readForecast(await res.json());
  } catch { /* no forecast: the plan still works without one */ }
  cache.set(key, { at: Date.now(), days });
  return days;
}
export function readForecast(j) {
  const d = j?.daily;
  if (!Array.isArray(d?.time)) return null;
  // Rain, gusts and codes cover the hour before their time, so the hour that starts at 14:00 is under 15:00.
  // Hour by hour is only worth trusting for a few days. After that the whole day counts as one.
  const h = j.hourly, at = new Map((h?.time ?? []).map((t, i) => [t, i])), v = (k, i) => h?.[k]?.[i] ?? null;
  const hours = (date, n) => { const from = at.get(date + 'T00:00'); return n > 5 || from == null || v('precipitation', from + 24) == null ? {} : { hours: Array.from({ length: 24 }, (_, x) => ({ mm: v('precipitation', from + x + 1), temp: v('temperature_2m', from + x), gust: v('wind_gusts_10m', from + x + 1), code: v('weather_code', from + x + 1) })) }; };
  return Object.fromEntries(d.time.map((t, i) => [t, {
    rain: (d.precipitation_sum?.[i] ?? 0) >= 4 || (d.precipitation_hours?.[i] ?? 0) >= 6,
    ice: d.temperature_2m_max?.[i] != null && d.temperature_2m_max[i] <= 2,
    ...hours(t, i),
  }]));
}
export async function places(q) {
  let res;
  try { res = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=' + encodeURIComponent(q), { signal: AbortSignal.timeout(8e3) }); } catch { throw new UserError('Town search isn’t answering. Try again later.', 502); }
  if (!res.ok) throw new UserError('Town search isn’t answering. Try again later.', 502);
  return ((await res.json()).results ?? []).map(r => ({ name: [r.name, r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude }));
}
