// Rides and training load. Load is on the usual scale where one hour flat out at FTP is 100.
import FitModule from 'fit-file-parser';
import { gunzipSync, unzipSync } from 'fflate';
import { addDays, clamp } from '../shared/engine.js';
import { UserError } from './errors.js';
import { readTrack } from './tracks.js';

const FitParser = FitModule.default ?? FitModule;
const num = v => Number.isFinite(+v) && v !== null && v !== '' ? +v : null;
export const stamp = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const isBike = s => /cycl|bik|ride|bmx/i.test(s ?? '') && !/motor/i.test(s);

export function withLoad(ride, profile) {
  const min = ride.min, hours = min / 60;
  let i = null, by = 'time only';
  if (ride.np && profile.ftp) { i = ride.np / profile.ftp; by = 'power'; }
  else if (ride.hr && profile.maxHr) { i = clamp(ride.hr / (profile.maxHr * .9), .4, 1.05); by = 'heart rate'; }
  else if (ride.effort) { i = { easy: .6, steady: .72, hard: .87 }[ride.effort]; by = 'how it felt'; }
  const load = i == null && ride.tss ? ride.tss : hours * (i ?? .65) ** 2 * 100;
  return { ...ride, date: ride.start.slice(0, 10), load: Math.round(load), by: i == null && ride.tss ? { garmin: 'Garmin', intervals: 'intervals.icu' }[ride.source] ?? 'the file' : by, hard: ride.effort === 'hard' || (i ?? 0) >= .8 && min >= 25 };
}

export function loadSummary(rides, today) {
  const sum = (a, b) => rides.filter(r => r.date >= addDays(today, a) && r.date < addDays(today, b)).reduce((t, r) => t + r.load, 0);
  const week = sum(-7, 0), usual = Math.round(sum(-35, -7) / 4);
  const enough = rides.some(r => r.date <= addDays(today, -21)) && usual > 0;
  return { week, usual, state: !enough ? null : week > usual * 1.3 ? 'heavy' : week < usual * .7 ? 'light' : 'usual' };
}

// Any ride file. The name only decides between the text formats, so a wrong one does no harm.
export async function readRideFile(buffer, name = '') {
  let bytes = buffer;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (bytes.length < 18 || bytes.readUInt32LE(bytes.length - 4) > 60e6) throw new UserError('That file is too large.');
    try { bytes = Buffer.from(gunzipSync(new Uint8Array(bytes))); } catch { throw new UserError('That .gz file couldn’t be opened.'); }
  }
  return /^\s*(\ufeff)?\s*</.test(bytes.subarray(0, 200).toString('utf8')) || /\.(tcx|gpx)(\.gz)?$/i.test(name) ? readTrack(bytes.toString('utf8')) : readFit(bytes);
}

export async function readFit(buffer) {
  let bytes = buffer;
  if (bytes.length > 1 && bytes[0] === 0x50 && bytes[1] === 0x4b) { // Garmin hands out .fit files inside a .zip
    let files;
    try { files = unzipSync(new Uint8Array(bytes), { filter: f => /\.fit$/i.test(f.name) && f.originalSize < 40e6 }); } catch { throw new UserError('That zip file couldn’t be opened.'); }
    const first = Object.values(files)[0];
    if (!first) throw new UserError('There is no .fit file in that zip.');
    bytes = Buffer.from(first);
  }
  const bad = new UserError('That isn’t a readable .fit file.');
  if (bytes.length < 14 || bytes.subarray(8, 12).toString('latin1') !== '.FIT') throw bad;
  let fit;
  try {
    fit = await new Promise((ok, no) => new FitParser({ force: true, mode: 'list', lengthUnit: 'km', speedUnit: 'km/h' }).parse(bytes, (e, d) => e ? no(e) : ok(d)));
  } catch { throw bad; }
  return rideFromFit(fit);
}

export function rideFromFit(fit) {
  const s = fit.sessions?.[0], start = s && new Date(s.start_time ?? s.timestamp), sec = num(s?.total_timer_time) ?? num(s?.total_elapsed_time);
  if (/strava/i.test(fit.file_ids?.[0]?.manufacturer ?? fit.file_id?.manufacturer ?? '')) throw new UserError('That ride was recorded by Strava, whose terms don’t allow its data in an app with AI.');
  if (!s || isNaN(start) || !sec) throw new UserError('That file has no finished activity in it.');
  const powers = (fit.records ?? []).map(r => num(r.power)), beats = (fit.records ?? []).map(r => num(r.heart_rate)).filter(Boolean); // MyWhoosh leaves the averages out
  return {
    source: 'file', ext: start.toISOString(), start: stamp(start), name: 'Ride from file', sport: String(s.sport ?? 'cycling'), bike: isBike(s.sport ?? 'cycling'),
    min: Math.max(1, Math.round(sec / 60)), km: num(s.total_distance) ? +num(s.total_distance).toFixed(1) : null,
    np: num(s.normalized_power) || normalizedPower(powers), hr: num(s.avg_heart_rate) || (beats.length ? Math.round(beats.reduce((a, b) => a + b, 0) / beats.length) : null), tss: num(s.training_stress_score), best20: best20(powers),
  };
}

// The best 20 minutes of a ride. 95% of it is the usual estimate of FTP.
export function best20(watts) {
  const p = watts.map(w => w ?? 0);
  if (p.length < 1200 || !p.some(Boolean)) return null;
  let roll = 0, best = 0;
  for (let i = 0; i < p.length; i++) { roll += p[i]; if (i >= 1200) roll -= p[i - 1200]; if (i >= 1199) best = Math.max(best, roll / 1200); }
  return Math.round(best) || null;
}
export function estimateFtp(rides, today) {
  const top = rides.filter(r => r.bike && r.best20 && r.date >= addDays(today, -90)).sort((a, b) => b.best20 - a.best20)[0];
  return top ? { watts: Math.round(top.best20 * .95), best20: top.best20, ride: top.name, date: top.date, from: { source: top.source, via: top.via } } : null;
}

// Fitness is a slow average of daily load (42 days), fatigue a quick one (7 days). Form is the gap between them.
export function fitness(rides, today, days = 90) {
  if (!rides.length) return { series: [], form: null, history: 0 };
  const by = {}; for (const r of rides) by[r.date] = (by[r.date] ?? 0) + r.load;
  const first = Object.keys(by).sort()[0], from = addDays(today, -days), series = [];
  let fit = 0, tired = 0, history = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    fit += ((by[d] ?? 0) - fit) / 42; tired += ((by[d] ?? 0) - tired) / 7; history++;
    if (d >= from) series.push({ date: d, fitness: +fit.toFixed(1), fatigue: +tired.toFixed(1), load: by[d] ?? 0 });
  }
  return { series, form: Math.round(fit - tired), history };
}

// A short look back at one ride against what was planned that day.
export function review(ride, planned, KINDS, dur) {
  const out = [];
  if (planned) {
    const K = KINDS[planned.kind], ratio = planned.min ? ride.min / planned.min : null;
    out.push(`The plan was ${planned.min ? `${K.name.toLowerCase()} for ${dur(planned.min)}` : 'a rest day'}.`);
    if (ratio) out.push(ratio > 1.25 ? 'You rode longer than planned.' : ratio < .75 ? 'You rode shorter than planned.' : 'You rode about the time planned.');
    if (!K.hard && ride.hard) out.push('It was harder than planned, so watch how your legs feel tomorrow.');
    else if (K.hard && !ride.hard) out.push('It was easier than planned. If the hard parts felt out of reach, that is a sign to recover.');
    else if (K.hard) out.push('You got the hard work done.');
  }
  if (ride.load >= 150) out.push('That is a big load, so expect to feel it for a day or two.');
  return out.join(' ');
}

// 30-second rolling average, fourth power mean. Records are taken as one per second.
export function normalizedPower(watts) {
  const p = watts.filter(w => w != null);
  if (p.length < 600) return null;
  let roll = 0, total = 0, n = 0;
  for (let i = 0; i < p.length; i++) {
    roll += p[i]; if (i >= 30) roll -= p[i - 30];
    if (i >= 29) { total += (roll / 30) ** 4; n++; }
  }
  return Math.round((total / n) ** .25) || null;
}
