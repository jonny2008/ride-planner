// Everything the app remembers, in one SQLite file in the user's own folder.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const freshState = () => ({
  v: 1, setup: false,
  profile: { ftp: null, maxHr: null, power: false, trainer: false, earliest: 390, latest: 1290, prefer: 'any', place: '', lat: null, lon: null },
  goals: [], locks: {}, skips: {}, events: [], marks: {}, checks: {},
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
    CREATE TABLE IF NOT EXISTS docs (key TEXT PRIMARY KEY, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS undo (id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS rides (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, ext TEXT, start TEXT NOT NULL, json TEXT NOT NULL, UNIQUE (source, ext));
    CREATE INDEX IF NOT EXISTS rides_start ON rides (start);
    CREATE TABLE IF NOT EXISTS wellness (date TEXT PRIMARY KEY, sleep REAL, hrv TEXT, ms REAL);
    CREATE TABLE IF NOT EXISTS feeds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT, ics TEXT NOT NULL, fetched INTEGER NOT NULL, error TEXT);
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, text TEXT NOT NULL, json TEXT);
  `);
  const q = sql => db.prepare(sql);
  const getDoc = (key, fallback) => { const r = q('SELECT json FROM docs WHERE key = ?').get(key); return r ? JSON.parse(r.json) : fallback; };
  const setDoc = (key, v) => q('INSERT INTO docs VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET json = excluded.json').run(key, JSON.stringify(v));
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
    canUndo: () => !!q('SELECT 1 FROM undo LIMIT 1').get(),

    secrets: () => getDoc('secrets', {}),
    setSecret(name, value) { const s = getDoc('secrets', {}); if (value) s[name] = value; else delete s[name]; setDoc('secrets', s); },
    getDoc, setDoc,

    rides: (from = '', to = '9999') => q('SELECT * FROM rides WHERE start >= ? AND start < ? ORDER BY start DESC').all(from, to).map(row),
    // One ride can arrive twice (a Garmin sync and a file). Same start within two minutes means the same ride.
    addRide({ source, ext = null, start, ...data }) {
      const known = ext != null && q('SELECT id FROM rides WHERE source = ? AND ext = ?').get(source, ext);
      const at = Date.parse(start + ':00Z');
      const near = known || q('SELECT id, start FROM rides WHERE substr(start, 1, 10) = ?').all(start.slice(0, 10)).find(r => Math.abs(Date.parse(r.start + ':00Z') - at) <= 12e4);
      if (near) {
        const old = q('SELECT source, json FROM rides WHERE id = ?').get(near.id), kept = JSON.parse(old.json);
        data = { ...data, effort: data.effort ?? kept.effort }; // what the rider said stays
        if (old.source !== 'garmin' || source === 'garmin') data = { ...data, best20: data.best20 ?? kept.best20, np: data.np ?? kept.np }; // Garmin's numbers never end up in a ride that isn't marked as Garmin's
        q('UPDATE rides SET source = ?, ext = ?, start = ?, json = ? WHERE id = ?').run(source, ext, start, JSON.stringify(data), near.id);
        return { id: near.id, added: false };
      }
      return { id: Number(q('INSERT INTO rides (source, ext, start, json) VALUES (?, ?, ?, ?)').run(source, ext, start, JSON.stringify(data)).lastInsertRowid), added: true };
    },
    rateRide(id, effort) { const r = row(q('SELECT * FROM rides WHERE id = ?').get(id)); if (!r) return false; const { id: _, source, ext, start, ...data } = r; q('UPDATE rides SET json = ? WHERE id = ?').run(JSON.stringify({ ...data, effort }), id); return true; },
    removeRide: id => q('DELETE FROM rides WHERE id = ?').run(id).changes > 0,

    wellnessSince: date => q('SELECT date, sleep, hrv, ms FROM wellness WHERE date >= ? ORDER BY date').all(date),
    hasGarmin: () => !!q("SELECT 1 FROM wellness UNION ALL SELECT 1 FROM rides WHERE source = 'garmin' LIMIT 1").get(),
    forgetGarmin: () => db.exec("DELETE FROM wellness; DELETE FROM rides WHERE source = 'garmin'; DELETE FROM docs WHERE key IN ('garmin', 'garminAi', 'planned'); DELETE FROM messages;"),
    wellness: date => q('SELECT sleep, hrv FROM wellness WHERE date = ?').get(date) ?? null,
    setWellness: (date, { sleep = null, hrv = null, ms = null }) => q('INSERT INTO wellness VALUES (?, ?, ?, ?) ON CONFLICT (date) DO UPDATE SET sleep = COALESCE(excluded.sleep, sleep), hrv = COALESCE(excluded.hrv, hrv), ms = COALESCE(excluded.ms, ms)').run(date, sleep, hrv, ms),

    feeds: () => q('SELECT * FROM feeds ORDER BY id').all(),
    addFeed: ({ name, url = null, ics }) => Number(q('INSERT INTO feeds (name, url, ics, fetched) VALUES (?, ?, ?, ?)').run(name, url, ics, Date.now()).lastInsertRowid),
    refreshFeed: (id, ics) => q('UPDATE feeds SET ics = ?, fetched = ?, error = NULL WHERE id = ?').run(ics, Date.now(), id),
    failFeed: (id, error) => q('UPDATE feeds SET error = ? WHERE id = ?').run(error, id),
    removeFeed: id => q('DELETE FROM feeds WHERE id = ?').run(id).changes > 0,

    messages: () => q('SELECT * FROM (SELECT * FROM messages ORDER BY id DESC LIMIT 60) ORDER BY id').all().map(msg),
    message: id => msg(q('SELECT * FROM messages WHERE id = ?').get(id)),
    addMessage: (who, text, extra) => Number(q('INSERT INTO messages (who, text, json) VALUES (?, ?, ?)').run(who, text, extra ? JSON.stringify(extra) : null).lastInsertRowid),
    setMessage: (id, extra) => q('UPDATE messages SET json = ? WHERE id = ?').run(JSON.stringify(extra), id),
    dropMessage: id => q('DELETE FROM messages WHERE id = ?').run(id),
    clearMessages: () => q('DELETE FROM messages').run(),

    wipe: () => db.exec('DELETE FROM docs; DELETE FROM undo; DELETE FROM rides; DELETE FROM wellness; DELETE FROM feeds; DELETE FROM messages;'),
  };
}
