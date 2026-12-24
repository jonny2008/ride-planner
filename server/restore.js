// Puts back the file made by "Download my data". It holds the plan, rides, nights and calendars, and no keys.
import { parseDate } from '../shared/engine.js';
import { checkIcs } from './calendar.js';
import { UserError } from './errors.js';
import { SOURCES, source } from './sources.js';
import { freshState } from './store.js';

const BAD = 'That isn’t a LegRoom data file. It is the one that Settings, Download my data makes.';
const known = v => Number.isFinite(v) ? v : null;

// `check` is given the plan before anything is saved, and throws when it can't be used.
export async function restore(store, body, { check = () => {}, all = true } = {}) {
  const { plan, rides, nights, calendars } = body ?? {}, items = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [], list = k => Array.isArray(plan?.[k]), object = k => plan?.[k] && typeof plan[k] === 'object' && !Array.isArray(plan[k]);
  if (plan?.v !== 1 || !list('goals') || !list('events') || !['profile', 'locks', 'marks', 'checks'].every(object)) throw new UserError(BAD);
  // Files from before version 0.4 have no nights in them and don't say what came from a service. What could have, going by the rides in the file, counts as a service's.
  if (!Array.isArray(nights)) {
    const from = [...new Map(items(rides).filter(r => source(r.source)).map(r => [r.source + r.via, { source: r.source, ...(r.via ? { via: r.via } : {}) }])).values()], any = SOURCES.map(s => ({ source: s.id }));
    if (from.length) { if (plan.profile.ftp) plan.profile.ftpFrom ??= from; for (const x of [...plan.goals, ...plan.events]) x.from ??= from; }
    for (const l of Object.values(plan.locks)) l.from ??= any;
    for (const c of Object.values(plan.checks)) c.from ??= Object.fromEntries(Object.keys(c).map(k => [k, any]));
  }
  const fresh = freshState(), next = { ...fresh, ...Object.fromEntries(Object.keys(fresh).map(k => [k, plan[k] ?? fresh[k]])), profile: { ...fresh.profile, ...plan.profile } };
  try { await check(next); } catch { throw new UserError(BAD); }
  store.save(next, { undoable: store.state().setup });
  let added = 0;
  for (const { id, date, load, by, hard, ...r } of items(rides)) if (r.source && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(r.start) && r.min > 0 && store.addRide(r).added) added++;
  if (!all) return { added };
  for (const n of items(nights)) if (source(n.source) && parseDate(n.date)) store.setNight(n.source, n.date, { sleep: known(n.sleep), hrv: ['low', 'unbalanced', 'balanced'].includes(n.hrv) ? n.hrv : null, ms: known(n.ms) });
  const have = new Set(store.feeds().map(f => f.name));
  for (const c of items(calendars)) { // the links aren't in the file, so these no longer update by themselves
    if (typeof c.ics !== 'string' || have.has(c.name) || store.feeds().length >= 12) continue;
    try { store.addFeed({ name: String(c.name || 'Calendar').slice(0, 60), ics: checkIcs(c.ics) }); } catch { /* an unreadable calendar is left out */ }
  }
  return { added, calendars: store.feeds().some(f => !f.url) };
}
