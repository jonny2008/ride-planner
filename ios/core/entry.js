// The iPhone app's own way in. Swift provides `host` (database, network, keychain, calendar, timers) and calls `planner`.
import './shims/globals.js';
import { createApp } from '../../server/app.js';
import { restore } from '../../server/restore.js';
import { openStore } from '../../server/store.js';
import { forgetCalendar } from './shims/calendar.js';
import { linksOf } from './shims/engine.js';

const store = openStore('planner.db');
// Keys live in the iPhone's keychain, not in the database.
store.secrets = () => JSON.parse(host.secrets() || '{}');
store.setSecret = (name, value) => { const s = store.secrets(); if (value) s[name] = value; else delete s[name]; host.saveSecrets(JSON.stringify(s)); };
const wipe = store.wipe;
store.wipe = () => { wipe(); host.saveSecrets('{}'); };

// Carries one line to the linked computer and one back. Null when it couldn't be reached.
const calls = new Map(); let lastCall = 0;
const talk = where => new Promise(ok => { calls.set(++lastCall, ok); host.talk(lastCall, JSON.stringify(where)); });
globalThis.__talked = (id, text) => { const f = calls.get(id); calls.delete(id); f?.(text ?? null); };

const app = createApp(store, { included: false, talk, device: 'iPhone' }), running = new Map();

app.get('/phone/links', (req, res) => res.json({ links: linksOf(+req.query.ref) }));

app.post('/phone/link', async (req, res) => { await app.link.meet(req.body?.code, req.body?.keep); res.json(app.link.view()); });
app.post('/phone/link/sync', async (req, res) => { await app.link.sync(); res.json(app.link.view()); });

// Brings in the file made by "Download my data" on the computer. It holds the plan and rides, and no keys.
app.post('/phone/import', async (req, res) => {
  res.json(await restore(store, req.body, { all: false }));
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
