// Ride files other than .fit: .tcx and .gpx. Both are XML, and only a few plain tags are needed.
import { UserError } from './errors.js';
import { num } from './http.js';
import { best20, isBike, normalizedPower, stamp } from './rides.js';

const tag = (xml, name) => xml.match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</`, 'i'))?.[1] ?? null;
const all = (xml, name) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}[\\s>][\\s\\S]*?</(?:\\w+:)?${name}>`, 'gi'))].map(m => m[0]);
const plain = s => s?.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&(lt|gt|quot|apos|amp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', apos: '\'', amp: '&' })[k]).trim().slice(0, 120);
const metres = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742e3 * Math.asin(Math.sqrt(x)); };

// Files record every few seconds, so fill the gaps to get one value a second. A gap over a minute is a stop.
export function eachSecond(points) {
  const out = [];
  points.forEach((p, i) => { const gap = i + 1 < points.length ? Math.round((points[i + 1].t - p.t) / 1000) : 1; if (gap > 0) out.push(...Array(gap > 60 ? 1 : gap).fill(p.watts)); });
  return out;
}

export function readTrack(xml) {
  if (/strava/i.test(xml.slice(0, 3000))) throw new UserError('That file was made by Strava, whose terms don’t allow its data in an app with AI. Use the original file from your bike computer.');
  const tcx = /<TrainingCenterDatabase/i.test(xml.slice(0, 3000)), body = tcx ? all(xml, 'Activity')[0] : /<gpx[\s>]/i.test(xml.slice(0, 3000)) ? xml : null;
  if (!body) throw new UserError('That isn’t a readable .tcx or .gpx file with a ride in it.');
  const points = all(body, tcx ? 'Trackpoint' : 'trkpt').map(p => ({
    t: Date.parse(tag(p, 'time')), watts: num(tag(p, tcx ? 'Watts' : 'power')), hr: num(tcx ? tag(p.match(/<HeartRateBpm[\s\S]*?<\/HeartRateBpm>/i)?.[0] ?? '', 'Value') : tag(p, 'hr')),
    lat: num(p.match(/\blat="([^"]+)"/)?.[1]), lon: num(p.match(/\blon="([^"]+)"/)?.[1]), far: num(tag(p, 'DistanceMeters')),
  })).filter(p => !isNaN(p.t));
  const laps = tcx ? all(body, 'Lap').map(l => l.replace(/<Track>[\s\S]*<\/Track>/i, '')) : [], sum = n => laps.reduce((a, l) => a + (num(tag(l, n)) ?? 0), 0);
  let sec = sum('TotalTimeSeconds'), far = sum('DistanceMeters');
  if (!sec) points.forEach((p, i) => { const gap = i ? (p.t - points[i - 1].t) / 1000 : 0; if (gap > 0 && gap <= 60) sec += gap; });
  if (!far && points[0]?.lat != null) points.forEach((p, i) => { if (i && p.lat != null && points[i - 1].lat != null) far += metres(points[i - 1], p); });
  const start = points[0] ? new Date(points[0].t) : new Date(tag(body, 'Id') ?? NaN);
  if (isNaN(start) || !sec) throw new UserError('That file is a route, not a recorded ride.');
  const watts = eachSecond(points), hrs = points.map(p => p.hr).filter(Boolean), sport = (tcx ? body.match(/Sport="([^"]*)"/i)?.[1] : tag(body, 'type')) || 'cycling';
  return {
    source: 'file', ext: start.toISOString(), start: stamp(start), name: (tcx ? '' : plain(all(body, 'trk')[0]?.match(/<name>([\s\S]*?)<\/name>/i)?.[1])) || 'Ride from file', sport, bike: isBike(sport),
    min: Math.max(1, Math.round(sec / 60)), km: far ? +(far / 1000).toFixed(1) : null, np: normalizedPower(watts), hr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null, tss: null, best20: best20(watts),
  };
}
