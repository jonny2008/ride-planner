// Everything the app remembers, in one SQLite file in the user's own folder.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ORDER = ['garmin', 'polar', 'whoop']; // when two services have the same night, the first one here is used

export const freshState = () => ({
  v: 1, setup: false,
  profile: { ftp: null, maxHr: null, power: false, trainer: false, earliest: 390, latest: 1290, prefer: 'any', place: '', lat: null, lon: null, wet: 'light', dark: false, indoors: false, indoorMax: 120, travel: null, cycleIn: false },
  goals: [], locks: {}, skips: {}, events: [], marks: {}, away: {}, checks: {},
});

export function dataDir() {
  if (process.env.RIDE_PLANNER_DATA) return path.resolve(process.env.RIDE_PLANNER_DATA);
  return process.platform === 'win32' && process.env.APPDATA ? path.join(process.env.APPDATA, 'ride-planner') : path.join(homedir(), '.ride-planner');
}

export function openStore(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  if (file !== ':memory:') chmodSync(file, 0o600); // holds API keys, so keep it to this user
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS docs (key TEXT PRIMARY KEY, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS undo (id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS rides (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, ext TEXT, start TEXT NOT NULL, json TEXT NOT NULL, UNIQUE (source, ext));
    CREATE INDEX IF NOT EXISTS rides_start ON rides (start);
    CREATE TABLE IF NOT EXISTS nights (date TEXT NOT NULL, source TEXT NOT NULL, sleep REAL, hrv TEXT, ms REAL, PRIMARY KEY (date, source));
    CREATE TABLE IF NOT EXISTS feeds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT, ics TEXT NOT NULL, fetched INTEGER NOT NULL, error TEXT);
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, text TEXT NOT NULL, json TEXT);
  `);
  const q = sql => db.prepare(sql);
  const getDoc = (key, fallback) => { const r = q('SELECT json FROM docs WHERE key = ?').get(key); return r ? JSON.parse(r.json) : fallback; };
  const setDoc = (key, v) => q('INSERT INTO docs VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET json = excluded.json').run(key, JSON.stringify(v));
  // Up to version 0.2 there was only Garmin.
  if (q("SELECT 1 FROM sqlite_master WHERE name = 'wellness'").get()) {
    db.exec("INSERT OR IGNORE INTO nights SELECT date, 'garmin', sleep, hrv, ms FROM wellness; DROP TABLE wellness; UPDATE docs SET key = 'sync:garmin' WHERE key = 'garmin';");
    const g = getDoc('garminAi', null);
    if (g) setDoc('sharing', { who: g.who ?? 'Claude', on: g.on ? ['garmin'] : [], ever: ['garmin'], from: g.from ?? 0 });
    q("DELETE FROM docs WHERE key = 'garminAi'").run();
  }
  const inOrder = rows => rows.sort((a, b) => ORDER.indexOf(a.source) - ORDER.indexOf(b.source));
  // Garmin says whether HRV is balanced. For the others, last night is compared with the rider's own past two months.
  function hrvStatus({ source, date, ms }) {
    const past = q('SELECT ms FROM nights WHERE source = ? AND date < ? AND ms IS NOT NULL ORDER BY date DESC LIMIT 60').all(source, date).map(r => r.ms);
    if (!ms || past.length < 14) return null;
    const mean = past.reduce((a, b) => a + b, 0) / past.length, sd = Math.sqrt(past.reduce((a, b) => a + (b - mean) ** 2, 0) / past.length);
    return ms < mean - 2 * sd ? 'low' : ms < mean - sd ? 'unbalanced' : 'balanced';
  }
  const row = r => r && ({ id: r.id, source: r.source, ext: r.ext, start: r.start, ...JSON.parse(r.json) });
  const msg = r => r && ({ id: r.id, who: r.who, text: r.text, ...(r.json ? JSON.parse(r.json) : {}) });

  return {
    close: () => db.close(),
    state: () => getDoc('state', null) ?? freshState(),
    save(next, { undoable = true } = {}) {
      const before = JSON.stringify(this.state());
      if (before === JSON.stringify(next)) return false;
      if (undoable) {
        q('INSERT INTO undo (json) VALUES (?)').run(before);
        q('DELETE FROM undo WHERE id NOT IN (SELECT id FROM undo ORDER BY id DESC LIMIT 30)').run();
      }
      setDoc('state', next);
      return true;
    },
    undo() {
      const r = q('SELECT * FROM undo ORDER BY id DESC LIMIT 1').get();
      if (!r) return false;
      q('DELETE FROM undo WHERE id = ?').run(r.id);
      setDoc('state', JSON.parse(r.json));
      return true;
    },
    clearUndo: () => q('DELETE FROM undo').run(),
    canUndo: () => !!q('SELECT 1 FROM undo LIMIT 1').get(),

    secrets: () => getDoc('secrets', {}),
    setSecret(name, value) { const s = getDoc('secrets', {}); if (value) s[name] = value; else delete s[name]; setDoc('secrets', s); },
    getDoc, setDoc,

    rides: (from = '', to = '9999') => q('SELECT * FROM rides WHERE start >= ? AND start < ? ORDER BY start DESC').all(from, to).map(row),
    hasRide: (source, ext) => !!q('SELECT 1 FROM rides WHERE source = ? AND ext = ?').get(source, ext),
    // One ride can arrive twice (a Garmin sync and a file). Same start within two minutes means the same ride.
    // `quiet` is for anything that arrives by itself: it never replaces a ride from somewhere else or brings back one the rider removed.
    addRide({ source, ext = null, start, ...data }, { quiet = false } = {}) {
      if (quiet && getDoc('removed', []).includes(`${source}:${ext}`)) return { added: false };
      const known = ext != null && q('SELECT id FROM rides WHERE source = ? AND ext = ?').get(source, ext);
      const at = Date.parse(start + ':00Z');
      const near = known || q('SELECT id, start FROM rides WHERE substr(start, 1, 10) = ?').all(start.slice(0, 10)).find(r => Math.abs(Date.parse(r.start + ':00Z') - at) <= 12e4);
      if (near) {
        const old = q('SELECT source, json FROM rides WHERE id = ?').get(near.id), kept = JSON.parse(old.json);
        if (quiet && old.source !== source && source !== 'garmin') return { id: near.id, added: false }; // Garmin has the most detail, so it may take over
        data = { ...data, effort: data.effort ?? kept.effort }; // what the rider said stays
        if (old.source === source || ['file', 'typed'].includes(old.source)) data = { ...data, best20: data.best20 ?? kept.best20, np: data.np ?? kept.np }; // a service's numbers never end up in a ride marked as something else
        q('UPDATE rides SET source = ?, ext = ?, start = ?, json = ? WHERE id = ?').run(source, ext, start, JSON.stringify(data), near.id);
        return { id: near.id, added: false };
      }
      return { id: Number(q('INSERT INTO rides (source, ext, start, json) VALUES (?, ?, ?, ?)').run(source, ext, start, JSON.stringify(data)).lastInsertRowid), added: true };
    },
    rateRide(id, effort) { const r = row(q('SELECT * FROM rides WHERE id = ?').get(id)); if (!r) return false; const { id: _, source, ext, start, ...data } = r; q('UPDATE rides SET json = ? WHERE id = ?').run(JSON.stringify({ ...data, effort }), id); return true; },
    removeRide(id) {
      const r = q('SELECT source, ext FROM rides WHERE id = ?').get(id); if (!r) return false;
      if (r.ext) setDoc('removed', [...getDoc('removed', []), `${r.source}:${r.ext}`].slice(-500));
      return q('DELETE FROM rides WHERE id = ?').run(id).changes > 0;
    },

    // Sleep and HRV, one row for each service. `may` leaves out services that whoever is asking shouldn't see.
    night(date, may = () => true) {
      const rows = inOrder(q('SELECT * FROM nights WHERE date = ?').all(date)).filter(r => may(r.source)), s = rows.find(r => r.sleep != null), h = rows.find(r => r.hrv || r.ms);
      return { sleep: s?.sleep ?? null, hrv: h ? h.hrv ?? hrvStatus(h) : null, sleepFrom: s?.source ?? null, hrvFrom: h?.source ?? null };
    },
    nightsSince(date) {
      const rows = inOrder(q('SELECT * FROM nights WHERE date >= ?').all(date)), one = rows.find(r => r.ms)?.source, out = {}; // each service measures HRV its own way, so a chart uses only one
      for (const r of rows) { const o = out[r.date] ??= { sleep: null, ms: null }; if (o.sleep == null && r.sleep != null) { o.sleep = r.sleep; o.sleepFrom = r.source; } if (r.source === one) o.ms = r.ms; }
      return { days: out, hrvFrom: one ?? null };
    },
    nights: () => q('SELECT * FROM nights ORDER BY date').all(),
    setNight: (source, date, { sleep = null, hrv = null, ms = null }) => q('INSERT INTO nights VALUES (?, ?, ?, ?, ?) ON CONFLICT (date, source) DO UPDATE SET sleep = COALESCE(excluded.sleep, sleep), hrv = COALESCE(excluded.hrv, hrv), ms = COALESCE(excluded.ms, ms)').run(date, source, sleep, hrv, ms),
    dropNights: (source, before) => q('DELETE FROM nights WHERE source = ? AND date < ?').run(source, before),
    hasData: source => !!q('SELECT 1 FROM nights WHERE source = ? UNION ALL SELECT 1 FROM rides WHERE source = ? LIMIT 1').get(source, source),
    forget(source, { chat = false } = {}) {
      for (const t of ['nights', 'rides']) q(`DELETE FROM ${t} WHERE source = ?`).run(source);
      // The other services look back further next time, in case they have a ride this one was covering.
      q("UPDATE docs SET json = json_set(json, '$.first', json('true')) WHERE key LIKE 'sync:%'").run();
      for (const k of ['sync:' + source, 'planned', 'folders:seen']) q('DELETE FROM docs WHERE key = ?').run(k);
      if (chat) q('DELETE FROM messages').run();
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    },

    feeds: () => q('SELECT * FROM feeds ORDER BY id').all(),
    addFeed: ({ name, url = null, ics }) => Number(q('INSERT INTO feeds (name, url, ics, fetched) VALUES (?, ?, ?, ?)').run(name, url, ics, Date.now()).lastInsertRowid),
    refreshFeed: (id, ics) => q('UPDATE feeds SET ics = ?, fetched = ?, error = NULL WHERE id = ?').run(ics, Date.now(), id),
    failFeed: (id, error) => q('UPDATE feeds SET error = ? WHERE id = ?').run(error, id),
    removeFeed: id => q('DELETE FROM feeds WHERE id = ?').run(id).changes > 0,

    messages: (last = 60) => q('SELECT * FROM (SELECT * FROM messages ORDER BY id DESC LIMIT ?) ORDER BY id').all(last).map(msg),
    message: id => msg(q('SELECT * FROM messages WHERE id = ?').get(id)),
    addMessage: (who, text, extra) => Number(q('INSERT INTO messages (who, text, json) VALUES (?, ?, ?)').run(who, text, extra ? JSON.stringify(extra) : null).lastInsertRowid),
    setMessage: (id, extra) => q('UPDATE messages SET json = ? WHERE id = ?').run(JSON.stringify(extra), id),
    dropMessage: id => q('DELETE FROM messages WHERE id = ?').run(id),
    clearMessages: () => q('DELETE FROM messages').run(),

    // VACUUM and the checkpoint rewrite the file, so nothing deleted can still be read out of it.
    wipe: () => db.exec('DELETE FROM docs; DELETE FROM undo; DELETE FROM rides; DELETE FROM nights; DELETE FROM feeds; DELETE FROM messages; VACUUM; PRAGMA wal_checkpoint(TRUNCATE);'),
  };
}
