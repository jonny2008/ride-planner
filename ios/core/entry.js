// The iPhone app's own way in. Swift provides `host` (database, network, keychain, calendar, timers) and calls `planner`.
import './shims/globals.js';
import { createApp } from '../../server/app.js';
import { UserError } from '../../server/errors.js';
import { bringIn } from '../../server/sessions.js';
import { SOURCES, source } from '../../server/sources.js';
import { freshState, openStore } from '../../server/store.js';
import { forgetCalendar } from './shims/calendar.js';
import { linksOf } from './shims/engine.js';

const store = openStore('planner.db');
// Keys live in the iPhone's keychain, not in the database.
store.secrets = () => JSON.parse(host.secrets() || '{}');
store.setSecret = (name, value) => { const s = store.secrets(); if (value) s[name] = value; else delete s[name]; host.saveSecrets(JSON.stringify(s)); };
const wipe = store.wipe;
store.wipe = () => { wipe(); host.saveSecrets('{}'); };

const app = createApp(store), running = new Map();

app.get('/phone/links', (req, res) => res.json({ links: linksOf(+req.query.ref) }));

// Brings in the file made by "Download my data" on the computer. It holds the plan and rides, and no keys.
app.post('/phone/import', (req, res) => {
  const { plan, rides, nights } = req.body ?? {}, list = k => Array.isArray(plan?.[k]), object = k => plan?.[k] && typeof plan[k] === 'object' && !Array.isArray(plan[k]);
  if (plan?.v !== 1 || !list('goals') || !list('events') || !['profile', 'locks', 'marks', 'checks'].every(object)) throw new UserError('That isn’t a data file from the computer version. On your computer, use Settings, then Download my data.');
  // Files from before version 0.4 have no nights in them and don't say what came from a service. What could have, going by the rides in the file, counts as a service's.
  if (!Array.isArray(nights)) {
    const from = [...new Map((Array.isArray(rides) ? rides : []).filter(r => source(r?.source)).map(r => [r.source + r.via, { source: r.source, ...(r.via ? { via: r.via } : {}) }])).values()], any = SOURCES.map(s => ({ source: s.id }));
    if (from.length) { if (plan.profile.ftp) plan.profile.ftpFrom ??= from; for (const x of [...plan.goals, ...plan.events]) x.from ??= from; }
    for (const l of Object.values(plan.locks)) l.from ??= any;
    for (const c of Object.values(plan.checks)) c.from ??= Object.fromEntries(Object.keys(c).map(k => [k, any]));
  }
  const fresh = freshState();
  store.save({ ...fresh, ...Object.fromEntries(Object.keys(fresh).map(k => [k, plan[k] ?? fresh[k]])), profile: { ...fresh.profile, ...plan.profile } }, { undoable: store.state().setup });
  let added = 0;
  for (const { id, date, load, by, hard, ...r } of Array.isArray(rides) ? rides : []) if (r.source && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(r.start) && r.min > 0 && store.addRide(r).added) added++;
  bringIn(store, req.body, SOURCES.filter(s => s.type === 'oauth').map(s => s.id)); // those can't sign in on a phone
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
