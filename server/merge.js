// Puts two copies of a plan back together after both have changed. The plan is taken apart into small named pieces, each with the time it
// last changed. For every piece the newer one wins, so a goal changed on the computer and a day fixed on the phone both survive.
import { GOAL_LIMITS } from '../shared/engine.js';
import { freshState } from './store.js';

const KEEP = 180 * 864e5; // how long a deleted piece is remembered, so a device that comes back late doesn't bring it back
const TOGETHER = { town: ['lat', 'lon', 'place'], hours: ['earliest', 'latest'], start: ['level', 'levelFrom'] }; // settings that only make sense as a set
const BY_ID = { goal: 'goals', event: 'events', routine: 'routine' }, BY_KEY = ['locks', 'skips', 'marks', 'away'];
const KNOWN = ['v', 'setup', 'profile', 'checks', ...Object.values(BY_ID), ...BY_KEY];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const safe = k => !['__proto__', 'constructor', 'prototype'].includes(k);

export function pieces(state) {
  const out = {}, p = state.profile, grouped = new Set(Object.values(TOGETHER).flat());
  if (state.setup) out['is/setup'] = true;
  for (const [name, fields] of Object.entries(TOGETHER)) out['profile/' + name] = fields.map(f => p[f] ?? null);
  for (const [k, v] of Object.entries(p)) if (!grouped.has(k) && !['from', 'ftpFrom'].includes(k)) out['profile/' + k] = { v, from: (k === 'ftp' ? p.ftpFrom : p.from?.[k]) ?? null };
  for (const [name, list] of Object.entries(BY_ID)) for (const x of state[list] ?? []) out[`${name}/${x.id}`] = x;
  out['is/order'] = state.goals.map(g => g.id);
  for (const list of BY_KEY) for (const [k, v] of Object.entries(state[list] ?? {})) out[`${list}/${k}`] = v;
  for (const [date, c] of Object.entries(state.checks)) for (const [k, v] of Object.entries(c)) if (k !== 'from') out[`checks/${date}/${k}`] = { v, from: c.from?.[k] ?? null };
  for (const [k, v] of Object.entries(state)) if (!KNOWN.includes(k)) out['also/' + k] = v; // anything a later version adds to the plan goes across whole
  return out;
}

export function whole(parts) {
  const s = freshState(), order = parts['is/order'] ?? [];
  s.setup = !!parts['is/setup'];
  for (const [key, v] of Object.entries(parts)) {
    const [, kind, name] = /^([a-z]+)\/(.+)$/s.exec(key) ?? [];
    if (!kind || !name.split('/').every(safe)) continue;
    if (kind === 'profile' && TOGETHER[name]) TOGETHER[name].forEach((f, i) => { s.profile[f] = v[i]; });
    else if (kind === 'profile') { s.profile[name] = v.v; if (v.from) { if (name === 'ftp') s.profile.ftpFrom = v.from; else s.profile.from = { ...s.profile.from, [name]: v.from }; } }
    else if (BY_ID[kind]) s[BY_ID[kind]].push(structuredClone(v));
    else if (BY_KEY.includes(kind)) s[kind][name] = structuredClone(v);
    else if (kind === 'also') s[name] = structuredClone(v);
    else if (kind === 'checks') { const [date, k] = name.split('/'), c = s.checks[date] ??= {}; if (!k) continue; c[k] = v.v; if (v.from) c.from = { ...c.from, [k]: v.from }; }
  }
  s.profile.place ??= '';
  const at = g => { const i = order.indexOf(g.id); return i < 0 ? order.length : i; };
  s.goals.sort((a, b) => at(a) - at(b) || (a.id < b.id ? -1 : 1));
  for (const l of [s.events, s.routine]) l.sort((a, b) => a.id < b.id ? -1 : 1);
  return s;
}

// `stamps` is { clock, at: { piece: time } }. The clock never runs behind anything seen from the other device, so a change made after
// a sync counts as later even when the two devices disagree about the time.
export const noStamps = () => ({ clock: 0, at: {} });
export function stamp(stamps, before, after, now) {
  const a = pieces(before), b = pieces(after), changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !same(a[k], b[k]));
  if (!changed.length) return stamps;
  const clock = Math.max(now, stamps.clock + 1), at = { ...stamps.at };
  for (const k of changed) at[k] = clock;
  for (const k of Object.keys(at)) if (!(k in b) && at[k] < now - KEEP) delete at[k];
  return { clock, at };
}
export const stampAll = (state, now) => ({ clock: now, at: Object.fromEntries(Object.keys(pieces(state)).map(k => [k, now])) });

// Gives back the joined plan, and `took`: what came from the other side, as [piece, value or undefined].
export function join(state, stamps, theirs) {
  const mine = pieces(state), at = { ...stamps.at }, took = [];
  for (const k of new Set([...Object.keys(theirs.parts), ...Object.keys(theirs.at)])) {
    const a = at[k] ?? 0, b = theirs.at[k] ?? 0, x = mine[k], y = theirs.parts[k];
    if (b < a || same(x, y) || b === a && (JSON.stringify(x) ?? '') > (JSON.stringify(y) ?? '')) { if (b > a) at[k] = b; continue; }
    at[k] = b; took.push([k, y]);
  }
  const next = put(mine, took);
  // Both sides may have added the same kind of goal, and there can only be one of each. The newer stays.
  for (const type of Object.keys(GOAL_LIMITS)) {
    const age = k => at[k] ?? 0, twins = Object.keys(next).filter(k => k.startsWith('goal/') && next[k].type === type).sort((a, b) => age(b) - age(a) || (a < b ? -1 : 1));
    for (const k of twins.slice(1)) { delete next[k]; took.push([k, undefined]); }
  }
  return { state: whole(next), stamps: { clock: Math.max(stamps.clock, theirs.clock ?? 0), at }, took };
}
function put(parts, took) { const out = { ...parts }; for (const [k, v] of took) if (v === undefined) delete out[k]; else out[k] = v; return out; }
export const patch = (state, took) => whole(put(pieces(state), took));
