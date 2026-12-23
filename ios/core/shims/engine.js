// The planning rules, remembering recent answers. An iPhone app runs this code without the fast compiler,
// and one screen asks for the same week several times.
import * as E from '../../../shared/engine.js';
export * from '../../../shared/engine.js';
const seen = new Map();
export function plan(week) {
  const key = JSON.stringify(week); let p = seen.get(key);
  if (!p) { p = E.plan(week); if (seen.size >= 12) seen.delete(seen.keys().next().value); }
  seen.delete(key); seen.set(key, p);
  return p;
}
