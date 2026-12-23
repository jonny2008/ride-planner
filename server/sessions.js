// What was planned on a day, and what the rider says happened. The answers never go to an AI and don't change the plan.
// They are the rider's own. The plan beside them may rest on a service's data, so it keeps `from`.
import { addDays, KINDS } from '../shared/engine.js';
import { UserError } from './errors.js';

export const DID = ['done', 'changed', 'missed'], FELT = ['easy', 'right', 'hard'], WHY = ['time', 'tired', 'unwell', 'weather', 'other'];
const ASK_FOR = 3; // days back. After that the memory of it is too vague to be worth asking about

const finished = a => !!a && (a.closed || !!a.felt || !!a.why);
const answers = store => store.getDoc('answers', {}), plans = store => store.getDoc('planned', {});

// The newest session still to ask about, or null. Today's counts once a ride is recorded or its time has passed.
export function question(store, today, now) {
  const all = answers(store), planned = plans(store);
  for (let i = 0; i <= ASK_FOR; i++) {
    const date = addDays(today, -i), a = all[date], p = a?.plan ?? planned[date];
    if (!p?.min || finished(a)) continue;
    if (!i && !a && !(p.start != null && now >= p.start + p.min) && !store.rides(today, addDays(today, 1)).some(r => r.bike)) continue;
    return { date, ago: i, kind: p.kind, name: KINDS[p.kind].name, min: p.min, did: a?.did ?? null };
  }
  return null;
}

export function answered(store, date, today) {
  const a = answers(store)[date];
  return a?.did ? { did: a.did, felt: a.felt ?? null, why: a.why ?? null, open: date >= addDays(today, -ASK_FOR) } : null;
}

// `did` comes first, then `felt` or `why`. `skip` ends the question at either step, and `did: null` starts it again.
export function answer(store, date, { did, felt, why, skip }, { today, at }) {
  const all = answers(store), a = all[date], plan = a?.plan ?? plans(store)[date];
  if (!plan?.min || date > today || date < addDays(today, -ASK_FOR)) throw new UserError('That session can’t be answered any more.', 404);
  if (did === null) delete all[date];
  else if (skip === true) all[date] = { ...a, plan, closed: true, at };
  else if (DID.includes(did)) all[date] = { did, plan, at };
  else if (FELT.includes(felt) && a?.did && a.did !== 'missed') all[date] = { ...a, felt, at };
  else if (WHY.includes(why) && a?.did === 'missed') all[date] = { ...a, why, at };
  else throw new UserError('Pick one of the answers.');
  store.setDoc('answers', all);
}

// Forgets plans that rest on a service's data, for days before a date, and keeps what the rider said.
const uses = (p, source) => [...p?.from ?? [], ...p?.first?.from ?? []].some(f => f.source === source);
export function dropPlans(store, source, before = '9999') {
  const all = answers(store);
  store.setDoc('planned', Object.fromEntries(Object.entries(plans(store)).filter(([date, p]) => date >= before || !uses(p, source))));
  for (const [date, a] of Object.entries(all)) if (date < before && uses(a.plan, source)) { if (a.did) delete a.plan; else delete all[date]; }
  store.setDoc('answers', all);
}

// From a file made by "Download my data". What is already here wins. Plans that rest on a service in `without`, which this
// device can't connect, are left out, because nothing here would ever clear them.
export function bringIn(store, { answers: theirs, planned }, without = []) {
  const object = v => v && typeof v === 'object' && !Array.isArray(v), day = d => /^\d{4}-\d\d-\d\d$/.test(d);
  const good = p => object(p) && Object.hasOwn(KINDS, p.kind) && p.min >= 0;
  const pick = (v, ok) => object(v) ? Object.fromEntries(Object.entries(v).filter(([d, x]) => day(d) && object(x) && ok(x))) : {};
  store.setDoc('answers', { ...pick(theirs, a => (!a.did || DID.includes(a.did)) && (!a.plan || good(a.plan))), ...answers(store) });
  store.setDoc('planned', { ...pick(planned, good), ...plans(store) });
  for (const id of without) dropPlans(store, id);
}
