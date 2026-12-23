// A made-up week for the website. The app's own planning rules (shared/engine.js) work out the rides.
import * as E from './engine.js';

const MONDAY = '2027-04-12'; // only its daylight and weekdays matter; no date is shown
export const FROM = 360, TO = 1320; // the board runs from 06:00 to 22:00
export const PARTS = [['morning', 360, 660], ['afternoon', 660, 1020], ['evening', 1020, 1320]];
const at = (title, start, end, draining = false) => ({ title, start: E.toMin(start), end: E.toMin(end), draining });

const COMMITMENTS = [[at('Lectures', '09:00', '13:00')], [at('Lab', '10:00', '16:00')], [at('Lectures', '11:00', '15:00')], [at('Work', '09:00', '17:00')], [at('Seminar', '10:00', '12:00')], [], [at('Family lunch', '12:00', '15:00')]];
export const TWISTS = {
  exam: { label: 'Exam on Friday', day: 4, event: at('Exam', '13:00', '16:00', true) },
  shift: { label: 'Late shift on Monday', day: 0, event: at('Late shift', '14:00', '21:30', true) },
  rain: { label: 'Rain on Sunday', day: 6, rain: true },
  sleep: { label: 'Bad night’s sleep', sleep: 4.8 },
};
export const fresh = () => ({ sleep: 7.8, legs: 'ok', on: [], blocked: [] });

// The free stretches of one part of a day, so blocking it out never covers a commitment.
export function gaps(day, part, events) {
  const [, from, to] = PARTS[part], out = [];
  let t = from;
  for (const e of [...events].sort((a, b) => a.start - b.start)) {
    if (e.start > t && t < to) out.push([t, Math.min(e.start, to)]);
    t = Math.max(t, e.end);
  }
  if (t < to) out.push([t, to]);
  return out.filter(([a, b]) => b - a >= 30);
}

export const commitments = (state, day) => [...COMMITMENTS[day], ...state.on.map(k => TWISTS[k]).filter(t => t.event && t.day === day).map(t => t.event)];

export function weekFor(state) {
  const dates = E.DAYS.map((_, i) => E.addDays(MONDAY, i)), wet = state.on.map(k => TWISTS[k]).filter(t => t.rain).map(t => t.day);
  return {
    monday: MONDAY, dates, today: 0, now: 360, load: 'usual', locks: {}, skips: {},
    check: { sleep: state.sleep, hrv: null, legs: state.legs },
    profile: { ftp: 240, power: true, trainer: true, earliest: 390, latest: 1290, prefer: 'any' },
    goals: [{ type: 'ftp', target: 255 }, { type: 'hours', target: 7 }, { type: 'rest', target: 1 }],
    days: dates.map((_, i) => {
      const own = commitments(state, i), busy = PARTS.flatMap((p, n) => state.blocked.includes(`${i}-${n}`) ? gaps(i, n, own).map(([start, end]) => ({ title: 'Busy', start, end })) : []);
      return { events: [...own, ...busy].sort((a, b) => a.start - b.start), done: [], rain: wet.includes(i), ice: false, forecast: true, dawn: 370, dusk: 1195 };
    }),
  };
}

export function planFor(state) {
  const week = weekFor(state);
  return { week, plan: E.plan(week) };
}

export const seasonFor = () => E.season([{ type: 'hours', target: 7 }, { type: 'event', name: 'Summer sportive', date: '2027-08-01' }], MONDAY);
