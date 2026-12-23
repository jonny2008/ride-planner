// The services that bring in rides, sleep and HRV, and what each one's terms say about AI.
// Terms were checked on 22 December 2026 and change often, so check them again before editing.
//   ai 'ask'    the rider may switch it on, for one AI company at a time
//   ai 'never'  it helps the fixed rules build the plan, and never goes to an AI
// Left out on purpose:
//   Strava      bans its data in any AI app, also when it arrives through another service.
//   Oura        bans giving its data to any app with AI in it, except through Oura's own AI connector.
//   Wahoo       bans passing its data to anyone else, even when the rider agrees. A folder of .fit files works instead.
//   Withings    can't sign in to an app that runs only on the rider's computer.
import * as garmin from './garmin.js';
import * as intervals from './intervals.js';
import * as polar from './polar.js';
import * as whoop from './whoop.js';

export const SOURCES = [
  { id: 'garmin', name: 'Garmin', type: 'key', ai: 'ask', api: garmin },
  { id: 'intervals', name: 'intervals.icu', type: 'key', ai: 'ask', api: intervals },
  { id: 'polar', name: 'Polar', type: 'oauth', ai: 'ask', api: polar },
  { id: 'whoop', name: 'WHOOP', type: 'oauth', ai: 'never', api: whoop },
];
export const source = id => SOURCES.find(s => s.id === id);
export const nameOf = id => source(id)?.name ?? null;

// What an AI may see, given the services the rider has agreed to share. Rides the rider typed in or
// imported from files are their own. `via` is where intervals.icu got a ride from.
export const allowed = shared => (id, via) => {
  const s = source(id);
  return !s || s.ai === 'ask' && shared.includes(id) && !intervals.PLAN_ONLY.test(via ?? '');
};

// What the plan keeps from a service's data is still that service's: an FTP estimate, sessions the rules planned with it
// that the rider then fixed or swapped, and what an AI suggested after seeing it. Each remembers where it came from in
// `from`, and an AI only sees it if it may see all of those. What the rider chose or typed is their own.
export const mergeOrigins = (...lists) => { const all = lists.flat().filter(Boolean); return [...new Map(all.map(o => [`${o.source} ${o.via ?? ''}`, o])).values()]; };

const AI_SET = { power: false, trainer: false, travel: null, cycleIn: false }; // what else an AI can set in the profile, and its value when unknown
export function stateFor(state, may) {
  const s = structuredClone(state), hidden = from => from?.some(f => !may(f.source, f.via));
  if (hidden(s.profile.ftpFrom)) s.profile.ftp = null;
  delete s.profile.ftpFrom;
  for (const [k, from] of Object.entries(s.profile.from ?? {})) if (hidden(from)) s.profile[k] = AI_SET[k];
  delete s.profile.from;
  for (const k of ['goals', 'events']) s[k] = s[k].filter(x => !hidden(x.from)).map(({ from, ...x }) => x);
  for (const [date, l] of Object.entries(s.locks)) if (hidden(l.from)) delete s.locks[date];
  for (const c of Object.values(s.checks)) { for (const [k, from] of Object.entries(c.from ?? {})) if (hidden(from)) delete c[k]; delete c.from; }
  return s;
}

export const same = (a, b) => JSON.stringify({ ...a, from: 0 }) === JSON.stringify({ ...b, from: 0 });
// Marks what changed between two states. `planned` gives the session the rules had on a day. `ai` is what the AI had seen.
export function markOrigins(old, next, { origins = [], planned = () => null, ai = null }) {
  const put = (o, from) => { if (from?.length) o.from = from; else delete o.from; };
  for (const [date, l] of Object.entries(next.locks)) {
    const was = old.locks[date];
    if (was && same(was, l)) put(l, was.from);
    else if (ai) put(l, ai);
    else if ((planned(date) ?? l.kind) === l.kind) put(l, was ? was.from : origins); // the same session kept, moved or resized
  }
  if (!ai?.length) return next;
  if (next.profile.ftp !== old.profile.ftp) next.profile.ftpFrom = ai;
  for (const k of Object.keys(AI_SET)) if (next.profile[k] !== old.profile[k]) next.profile.from = { ...next.profile.from, [k]: ai };
  for (const k of ['goals', 'events']) for (const x of next[k]) if (!old[k].some(o => o.id === x.id && same(o, x))) x.from = ai;
  for (const [date, c] of Object.entries(next.checks)) for (const k of ['sleep', 'hrv', 'legs']) if (c[k] !== old.checks[date]?.[k]) c.from = { ...c.from, [k]: ai };
  return next;
}
