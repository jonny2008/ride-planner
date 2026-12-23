// Downloads: a session as a .zwo workout for Zwift and similar apps, and a week as a calendar file. fit.js makes the .fit ones.
import { NAME } from './name.js';
import { KINDS, addDays, hm, stepsText } from '../shared/engine.js';

const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
export function zwoFor(day) {
  const seg = day.segments, pc = p => (p / 100).toFixed(2), last = seg.length - 1;
  const steps = seg.map(([m, p], i) => i === 0 && last > 1 ? `    <Warmup Duration="${m * 60}" PowerLow="0.45" PowerHigh="${pc(p + 7)}"/>` : i === last && last > 1 ? `    <Cooldown Duration="${m * 60}" PowerLow="${pc(p)}" PowerHigh="0.40"/>` : `    <SteadyState Duration="${m * 60}" Power="${pc(p)}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<workout_file>\n  <author>${xml(NAME)}</author>\n  <name>${xml(KINDS[day.kind].name)} ${day.date}</name>\n  <description>${xml(day.target)}</description>\n  <sportType>bike</sportType>\n  <workout>\n${steps.join('\n')}\n  </workout>\n</workout_file>\n`;
}

const text = s => String(s).replace(/[\\;,]/g, c => '\\' + c).replace(/\r?\n/g, '\\n');
const fold = line => { let out = '', n = 0; for (const c of line) { const b = Buffer.byteLength(c); if (n + b > 74) { out += '\r\n '; n = 1; } out += c; n += b; } return out; };
export function icsFor(days, now, way = 'effort') {
  const at = (date, m) => { const d = m >= 1440 ? addDays(date, 1) : date; return d.replaceAll('-', '') + 'T' + hm(m % 1440).replace(':', '') + '00'; };
  const made = now.toISOString().replace(/[-:]|\.\d+/g, ''), out = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${NAME}//EN`];
  const add = (id, date, start, min, title, note) => out.push('BEGIN:VEVENT', `UID:${id}-${date}@ride-planner`, `DTSTAMP:${made}`, `DTSTART:${at(date, start)}`, `DTEND:${at(date, start + min)}`, `SUMMARY:${text(title)}`, `DESCRIPTION:${text(note)}`, 'END:VEVENT');
  for (const d of days) {
    if (d.past) continue;
    if (d.start != null) add('ride', d.date, d.start, d.min, d.name, d.fixed ? d.target : `${d.target}\n\n${stepsText(d.steps, way)}`);
    if (d.strength) add('strength', d.date, d.strength.start, d.strength.min, 'Strength', '30 minutes');
  }
  return [...out, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
