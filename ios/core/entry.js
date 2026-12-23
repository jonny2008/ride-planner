// The iPhone app's own way in. Swift provides `host` (database, network, keychain, calendar, timers) and calls `planner`.
import './shims/globals.js';
import { createApp } from '../../server/app.js';
import { UserError } from '../../server/errors.js';
import { freshState, openStore } from '../../server/store.js';
import { forgetCalendar } from './shims/calendar.js';

const store = openStore('planner.db');
// Keys live in the iPhone's keychain, not in the database.
store.secrets = () => JSON.parse(host.secrets() || '{}');
store.setSecret = (name, value) => { const s = store.secrets(); if (value) s[name] = value; else delete s[name]; host.saveSecrets(JSON.stringify(s)); };
const wipe = store.wipe;
store.wipe = () => { wipe(); host.saveSecrets('{}'); };

const app = createApp(store), running = new Map();

// Brings in the file made by "Download my data" on the computer. It holds the plan and rides, and no keys.
app.post('/phone/import', (req, res) => {
  const { plan, rides } = req.body ?? {}, list = k => Array.isArray(plan?.[k]), object = k => plan?.[k] && typeof plan[k] === 'object' && !Array.isArray(plan[k]);
  if (plan?.v !== 1 || !list('goals') || !list('events') || !['profile', 'locks', 'marks', 'checks'].every(object)) throw new UserError('That isn’t a Ride Planner data file. On your computer, use Settings, then Download my data.');
  const fresh = freshState();
  store.save({ ...fresh, ...Object.fromEntries(Object.keys(fresh).map(k => [k, plan[k] ?? fresh[k]])), profile: { ...fresh.profile, ...plan.profile } }, { undoable: store.state().setup });
  let added = 0;
  for (const { id, date, load, by, hard, ...r } of Array.isArray(rides) ? rides : []) if (r.source && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(r.start) && r.min > 0 && store.addRide(r).added) added++;
  res.json({ added });
});

globalThis.planner = {
  call(id, method, url, body, binary) {
    const req = app.request(method, url, body, binary);
    running.set(id, req);
    req.done.then(r => { running.delete(id); host.answer(id, r.status, r.body, r.type); });
  },
  cancel: id => running.get(id)?.close(),
  calendarChanged: forgetCalendar,
};
