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
