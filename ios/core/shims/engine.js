// The planning rules, remembering recent answers. An iPhone app runs this code without the fast compiler,
// and one screen asks for the same week several times.
import * as E from '../../../shared/engine.js';
export * from '../../../shared/engine.js';
// The connection lines plan today again for each unusual input. That is slow here, so a view goes out with a number in their
// place, and the Today screen asks for that number's lines afterwards, at /phone/links. A view made for the AI or for one of
// its suggestions gets a number of its own, so the rider's lines always belong to the plan on the screen.
const views = new Map(); let count = 0;
export function links(week, P) {
  if (!P.days[week.today]) return null;
  views.set(++count, { week, P }); if (views.size > 24) views.delete(views.keys().next().value);
  return { ref: count };
}
export const linksOf = ref => { const v = views.get(ref); return v ? E.links(v.week, v.P) : null; };
const seen = new Map();
export function plan(week) {
  const key = JSON.stringify(week); let p = seen.get(key);
  if (!p) { p = E.plan(week); if (seen.size >= 12) seen.delete(seen.keys().next().value); }
  seen.delete(key); seen.set(key, p);
  return p;
}
