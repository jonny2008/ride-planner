import * as E from './engine.js';
import { FROM, PARTS, TO, TWISTS, commitments, fresh, gaps, planFor, seasonFor } from './sample.js';

const $ = id => document.getElementById(id), SPAN = TO - FROM, pc = m => (m - FROM) / SPAN * 100 + '%', wide = m => m / SPAN * 100 + '%';
const put = (e, start, min) => { e.style.setProperty('--at', pc(start)); e.style.setProperty('--long', wide(min)); }; // the style sheet lays days out as columns, or as rows on a phone
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let state = fresh(), last = null, touched = false, cursor = [0, 0];

const rows = E.DAYS.map((day, i) => {
  const name = make('b'), when = make('small'), track = make('div', { className: 'track' });
  const slots = PARTS.map(([part, a, b], n) => {
    const s = make('button', { type: 'button', ariaLabel: `Busy on ${day} ${part}` });
    put(s, a, b - a);
    s.dataset.at = `${i}-${n}`;
    return s;
  });
  track.append(...slots);
  const li = make('li', {}, make('span', { className: 'dn', textContent: day.slice(0, 3) }), make('div', { className: 'what' }, name, when), track);
  $('days').append(li);
  return { li, name, when, track, slots };
});

for (const [id, t] of Object.entries(TWISTS)) $('twists').append(make('button', { type: 'button', textContent: t.label, id: `t-${id}` }));

// Each ride keeps its own bar, so it can slide from one day to another.
const bars = new Map();
function drawRides(days) {
  const seen = new Set(), count = {};
  for (const d of days) {
    if (d.start == null) continue;
    const key = d.kind + (count[d.kind] = (count[d.kind] ?? 0) + 1);
    let bar = bars.get(key);
    const isNew = !bar || bar.classList.contains('off');
    if (!bar) { bar = make('i', {}, make('b'), make('span')); bars.set(key, bar); $('rides').append(bar); }
    if (isNew) { bar.style.transition = 'none'; bar.className = 'off'; }
    bar.style.setProperty('--i', d.i); put(bar, d.start, d.min);
    bar.firstChild.textContent = E.KINDS[d.kind].name.replace('Endurance ride', 'Endurance'); bar.lastChild.textContent = E.hm(d.start);
    if (isNew) { bar.offsetWidth; bar.style.transition = ''; }
    bar.className = E.KINDS[d.kind].hard ? 'hard' : '';
    seen.add(key);
  }
  for (const [key, bar] of bars) if (!seen.has(key)) bar.classList.add('off');
}

// Each input is joined to today's session. A thick line means that input changed it.
function drawLinks(links) {
  const old = $('lines').children, y = i => (i + .5) / links.length * 100;
  if (old.length !== links.length) $('lines').replaceChildren(...links.map(() => document.createElementNS($('lines').namespaceURI, 'path')));
  const some = links.some(l => l.turned);
  links.forEach((l, i) => { old[i].setAttribute('d', `M0 ${y(i)}C55 ${y(i)} 45 50 100 50`); old[i].setAttribute('class', l.turned ? 'turned' : some ? 'faint' : ''); });
  $('why').replaceChildren(...links.map(l => make('div', { className: l.turned ? 'turned' : some ? 'faint' : '' }, make('dt', { textContent: l.name }), make('dd', { textContent: l.text }))));
}
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

function drawToday(week, plan) {
  const d = plan.days[0], shape = E.segments(d.kind, d.min), links = E.links(week, plan), turned = links.filter(l => l.turned).map(l => l.name.toLowerCase()), kind = E.KINDS[d.kind].hard ? 'hard' : d.min ? 'easier' : 'rest';
  $('slept').textContent = `${state.sleep.toFixed(1)} hours`; $('sleep').value = state.sleep;
  $('sleep').setAttribute('aria-valuetext', `${state.sleep.toFixed(1)} hours`);
  document.querySelector(`[name=legs][value=${state.legs}]`).checked = true;
  $('call').textContent = `Why Monday is ${{ hard: 'a hard', easier: 'an easier', rest: 'a rest' }[kind]} day`;
  $('because').textContent = turned.length ? `The thick ${turned.length > 1 ? 'lines show' : 'line shows'} what changed today: ${list(turned)}. Take ${turned.length > 1 ? 'them' : 'it'} away and Monday’s session would be different.` : kind === 'hard' ? 'Nothing stands in the way of a hard session. Move the slider or pick heavy legs, and watch which line takes over.' : 'Nothing here ruled out more. This is simply how the week fits together best.';
  drawLinks(links);
  $('session').textContent = E.KINDS[d.kind].name;
  $('when').textContent = d.min ? `${E.hm(d.start)}, ${E.dur(d.min).replaceAll(' ', '\u00a0')}` : 'No riding';
  $('target').textContent = E.target(week.profile, d.kind, d.min) + '.';
  $('shape').replaceChildren(...shape.map(([min, power]) => { const b = make('i', { className: power > 80 ? 'hard' : '' }); b.style.flex = min; b.style.height = power / 1.2 + '%'; return b; }));
  $('shape').setAttribute('aria-label', shape.length ? `Shape of the session: ${shape.map(([m, p]) => `${m} minutes ${p > 80 ? 'hard' : 'easy'}`).join(', ')}` : 'Nothing to ride today');
}

function draw() {
  const { week, plan } = planFor(state), changes = last ? E.diff(last, plan) : [], first = !last;
  plan.days.forEach((d, i) => {
    const r = rows[i], own = commitments(state, i);
    r.name.textContent = E.KINDS[d.kind].name;
    r.when.textContent = [d.min ? `${E.dur(d.min)} at ${E.hm(d.start)}` : 'No riding', week.days[i].rain && 'rain'].filter(Boolean).join(', ');
    r.li.className = changes.some(c => c.day === E.DAYS[i]) ? 'new' : ''; r.li.classList.toggle('wet', week.days[i].rain);
    r.track.querySelectorAll('span').forEach(s => s.remove());
    for (const e of week.days[i].events) {
      const s = make('span', { textContent: e.title, className: own.includes(e) && !e.draining ? '' : 'set' });
      put(s, e.start, e.end - e.start);
      r.track.append(s);
    }
    r.slots.forEach((s, n) => {
      const on = state.blocked.includes(s.dataset.at);
      s.disabled = !on && !gaps(i, n, own).length;
      s.setAttribute('aria-pressed', on);
      s.tabIndex = cursor[0] === i && cursor[1] === n ? 0 : -1;
    });
  });
  drawRides(plan.days);
  drawToday(week, plan);
  for (const id of Object.keys(TWISTS)) $(`t-${id}`).setAttribute('aria-pressed', id === 'sleep' ? state.sleep <= TWISTS.sleep.sleep : state.on.includes(id));
  $('reset').hidden = JSON.stringify(state) === JSON.stringify(fresh());
  if (!first) $('moved').textContent = changes.length ? 'What changed. ' + changes.map(c => `${c.day}: ${c.to[0].toLowerCase()}${c.to.slice(1)}`).join('. ') + '.' : 'The rides already fit, so nothing moved.';
  last = plan;
}

const change = f => { touched = true; f(); draw(); };
const flip = (list, x) => list.includes(x) ? list.filter(y => y !== x) : [...list, x];

function twist(id) {
  if (id === 'sleep') state.sleep = state.sleep <= TWISTS.sleep.sleep ? fresh().sleep : TWISTS.sleep.sleep;
  else state.on = flip(state.on, id);
}
$('twists').addEventListener('click', e => { const b = e.target.closest('button'); if (b) change(() => twist(b.id.slice(2))); });
$('reset').addEventListener('click', () => { change(() => { state = fresh(); }); $('t-exam').focus({ preventScroll: true }); });
$('days').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) change(() => { cursor = b.dataset.at.split('-').map(Number); state.blocked = flip(state.blocked, b.dataset.at); });
});
// One Tab stop for the board; the arrow keys move around it.
$('days').addEventListener('keydown', e => {
  const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
  if (!step) return;
  e.preventDefault();
  let [i, n] = cursor;
  do { i += step[0]; n += step[1]; } while (rows[i]?.slots[n]?.disabled);
  const next = rows[i]?.slots[n];
  if (!next) return;
  rows[cursor[0]].slots[cursor[1]].tabIndex = -1;
  cursor = [i, n]; next.tabIndex = 0; next.focus();
});
$('sleep').addEventListener('input', e => change(() => { state.sleep = +e.target.value; }));
$('checkin').addEventListener('change', e => { if (e.target.name === 'legs') change(() => { state.legs = e.target.value; }); });
$('checkin').addEventListener('submit', e => e.preventDefault());

const weeks = seasonFor().weeks;
$('season').replaceChildren(...weeks.map((w, i) => {
  const day = w.left === 0, name = day ? 'Event' : i === 0 || weeks[i - 1].phase !== w.phase ? E.PHASES[w.phase] : '';
  const li = make('li', { className: day ? 'day' : w.easy ? 'easy' : '' }, make('i', { textContent: Math.round(w.hours * 2) / 2 }), make('span', { textContent: name }));
  li.style.setProperty('--h', w.hours);
  return li;
}));

draw();

// Show the idea once: an exam turns up on Friday. Skipped if the visitor has started, or prefers less motion.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const seen = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    seen.disconnect();
    setTimeout(() => { if (!touched) { twist('exam'); draw(); } }, 1600);
  }, { threshold: .4 });
  seen.observe($('board'));
}
