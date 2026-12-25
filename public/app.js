// The page. The server works everything out; this file draws the answer and sends changes back.
import { createSession } from './session.js';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const mins = t => { const [h, m] = (t || '').split(':'); return +h * 60 + +m; };
const dur = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '');
const day = s => { const [y, m, d] = s.split('-'); return new Date(+y, m - 1, +d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
const show = (s, o) => day(s).toLocaleDateString('en-GB', o);
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const KINDS = { rest: 'Rest day', recovery: 'Recovery spin', endurance: 'Endurance ride', sweetspot: 'Sweet spot', threshold: 'Threshold', vo2: 'Short hard efforts', climb: 'Climbing repeats', long: 'Long ride' };

let places = [], nearby = false, V = null, week = null, sel = null, open = false, busy = null, pending = '', timer;
function toast(t) { $('toast').textContent = t; clearTimeout(timer); timer = setTimeout(() => { $('toast').textContent = ''; }, 6000); }
async function api(path, { method = 'POST', body, raw, signal } = {}) {
  let r;
  try { r = await fetch('/api/' + path, { method, signal, headers: { 'x-ride-planner': '1', ...(raw ? { 'content-type': 'application/octet-stream' } : body ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body && JSON.stringify(body)) }); } catch (e) { throw e.name === 'AbortError' ? e : new Error('The app isn’t running. Start it again and reload this page.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { code: j.code });
  return j;
}
const session = createSession({ api, toast, week: () => week, saved: () => load(week) });
const run = async f => { try { return await f(); } catch (e) { toast(e.message); } };
function take(v) {
  const moved = week !== v.monday; V = v; week = v.monday;
  if (moved || !v.days.some(d => d.date === sel)) { sel = (v.days.find(d => d.today) ?? v.days[0]).date; open = false; }
  render();
}
const load = w => run(async () => take(await api('view' + (w ? '?week=' + w : ''), { method: 'GET' })));
const change = (...changes) => run(async () => { nearby = $('around').contains(document.activeElement); take(await api('change', { body: { week, changes } })); });
const picked = () => V.days.find(d => d.date === sel);
// A fixed copy of the selected session with some fields changed.
const pin = (d, more) => change({ op: 'set_session', date: d.date, kind: d.kind, minutes: d.min, ...(d.wanted != null ? { start: hm(d.wanted) } : {}), ...more });

const TESTERS = document.body.dataset.testers === 'yes', DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']; // a tester's copy has no services to connect
for (const k of ['s', 'w']) $(k + '-days').innerHTML = DAYS.map((d, i) => `<label class="tick"><input type="checkbox" id="${k}-day-${i}" value="${i}">${d}</label>`).join('');
const ticked = k => [...$(k + '-days').querySelectorAll(':checked')].map(x => +x.value);
const SEGS = [['hrv', 'HRV', [['low', 'Low'], ['unbalanced', 'A bit off'], ['balanced', 'Normal']]], ['legs', 'Legs', [['heavy', 'Heavy'], ['ok', 'Normal'], ['fresh', 'Fresh']]]];
$('segs').innerHTML = SEGS.map(([k, n, o]) => `<fieldset><legend id="l-${k}">${n}</legend><div class="seg">${o.map(([v, t]) => `<label><input type="radio" name="${k}" id="${k}-${v}" value="${v}"><span>${t}</span></label>`).join('')}</div></fieldset>`).join('');

function render() {
  route();
  if (!V.setup) return;
  const focus = document.activeElement?.id, d = picked(), c = V.check;
  $('when').textContent = (d.today ? 'Today, ' : '') + show(d.date, { weekday: 'long', day: 'numeric', month: 'long' });
  $('title').textContent = d.label.replace(', ' + dur(d.min), '');
  $('sub').textContent = d.past ? d.rides.map(r => r.name).join(', ') : (d.start != null ? `${dur(d.min)} at ${hm(d.start)}, ${d.inside ? 'indoors' : 'outdoors'}. ` : d.clash ? `${dur(d.min)}, but no free time for it yet. ` : '') + d.target + '.';
  $('prof').innerHTML = d.segments.map(([m, p]) => `<i class="${p > 80 ? 'h' : ''}" style="flex:${m};height:${p / 1.18}%"></i>`).join(''); // empty on a rest day
  $('prof').setAttribute('aria-label', d.segments.length ? 'Effort over the ride. ' + d.target : 'No session');
  $('carry').innerHTML = !d.steps.length || d.fixed ? '' : `${d.today ? '<button class="go" id="start-it" data-start>Start this session</button>' : ''}<button id="take-it" data-take>Send it to a device</button>`;
  $('why').innerHTML = d.reasons.map(([a, b, id]) => `<div><dt${a === 'Clash' ? ' class="clash"' : ''}>${esc(a)}</dt><dd>${esc(b)}${id ? ` <a href="#science-${id}" aria-label="The science behind ${esc(a.toLowerCase())}">The science</a>` : ''}</dd></div>`).join('');

  drawLinks(d);

  $('check').hidden = !V.thisWeek;
  $('ready').textContent = c.score ?? '';
  const used = [...new Set([c.from.sleep, c.from.hrv].filter(Boolean))];
  $('readytext').innerHTML = c.score == null ? 'How do you feel? Set any of these and today’s ride adjusts.' : `Recovery out of 100${used.length ? ', using data from ' + used.join(' and ') : ''}. <a href="#science-recovery">How it’s worked out</a>`;
  $('call').hidden = !V.verdict; if (V.verdict) { $('call').className = 'call ' + V.verdict.call; $('call').innerHTML = `<b>${V.verdict.title}.</b> ${V.verdict.text}`; }
  $('sleep').value = c.sleep ?? 7.5; $('sleep').classList.toggle('unset', c.sleep == null);
  $('sleepv').textContent = c.sleep == null ? 'not set' : `${c.sleep} h${c.from.sleep ? ' from ' + c.from.sleep : ''}`;
  for (const [k, , o] of SEGS) for (const [v] of o) $(k + '-' + v).checked = c[k] === v;
  for (const [k, n] of SEGS) $('l-' + k).textContent = n + (c.from[k] ? ', from ' + c.from[k] : '');
  $('l-hrv').closest('fieldset').hidden = !V.askHrv;
  $('hrv-ask').hidden = !!c.from.hrv; $('hrv-ask').textContent = V.askHrv ? 'Don’t ask about HRV' : 'My watch or app shows HRV';
  $('loadtext').textContent = V.load.state ? `Training load${c.from.load ? ', using rides from ' + c.from.load + ',' : ''} is ${V.load.week} over the last 7 days. Your usual week is ${V.load.usual}.` : 'Training load counts once you have three weeks of rides.';

  $('weekname').textContent = V.thisWeek ? 'Your week' : 'Week of ' + show(V.monday, { day: 'numeric', month: 'long' });
  $('now').disabled = V.thisWeek; $('undo').disabled = !V.canUndo;
  $('sum').textContent = `${dur(V.sum.min)} of riding, ${many(V.sum.hard, 'hard session')}, ${many(V.sum.off, 'day')} off.`;
  $('matters').hidden = !V.priorities; $('matters').textContent = V.priorities?.text ?? '';
  $('changed').innerHTML = !V.changed ? '' : V.changed.length ? '<b>The plan adjusted</b><br>' + V.changed.map(c => `${c.day}: ${esc(c.from)} is now ${esc(c.to)}`).join('<br>') : 'Saved. The sessions stay the same.';
  $('moved').innerHTML = nearby ? $('changed').innerHTML : ''; // said again beside the simple settings when the change was made there
  $('ics').href = '/api/calendar?week=' + week;
  drawNews(); drawWeek(); around(); goals(); drawSeason(); log();
  if (focus && $(focus) && document.activeElement !== $(focus)) $(focus).focus({ preventScroll: true });
}
// What a changed calendar moved, and whether the sessions already put on a device still match.
function drawNews() {
  const moves = V.news.flatMap(n => n.moves.map(m => `<li>${n.next ? 'Next ' : ''}${m.day}: ${esc(m.from)} is now ${esc(m.to)}</li>`)), events = V.news.flatMap(n => n.events), more = events.length - 4;
  const html = !moves.length ? '' : `<h3>Your calendar changed</h3><p>${events.slice(0, 4).map(esc).join('. ')}${more > 0 ? `, and ${many(more, 'more change')}` : ''}.</p><p><b>So the plan moved these, and left the rest alone where it could</b></p><ul>${moves.join('')}</ul><button id="news-ok">Got it</button>`;
  if ($('news').dataset.html !== html) { $('news').innerHTML = html; $('news').dataset.html = html; } // kept as it is, so a screen reader says it once
  const o = V.outdated;
  $('outdated').innerHTML = !o ? '' : `<p>${many(o.count, 'session')} ${o.count === 1 ? 'has' : 'have'} changed since you sent your week to ${o.to === 'garmin' ? 'your ' : ''}${esc(o.name)}.</p><button id="resend">${o.to === 'garmin' ? 'Copy them again' : o.to === 'zwift' ? 'Update Zwift' : 'Make the files again'}</button>`;
}
// What today's session hangs on, each joined to it by a line. A thick line means that input changed it.
let shown;
function drawLinks(d) {
  const links = d.today && V.links, turned = links ? links.filter(l => l.turned) : [], names = turned.map(l => l.name === 'HRV' ? l.name : l.name.toLowerCase()), cls = l => l.turned ? 'turned' : turned.length ? 'faint' : '';
  $('links').classList.toggle('on', !!links);
  $('because').textContent = !links ? '' : !turned.length ? 'Nothing here held today’s session back. This is how the week fits together.' : `The thick ${turned.length > 1 ? 'lines show' : 'line shows'} what changed today: ${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' : ''}${names.at(-1)}.`;
  if (shown !== d.date + !!links) { shown = d.date + !!links; $('reasons').open = !links; }
  if (!links) return;
  const svg = $('lines'), y = i => (i + .5) / links.length * 100;
  if (svg.children.length !== links.length) svg.replaceChildren(...links.map(() => document.createElementNS(svg.namespaceURI, 'path'))); // kept between answers, so a line can ease from thin to thick
  links.forEach((l, i) => { const p = svg.children[i]; p.setAttribute('d', `M0 ${y(i)}C55 ${y(i)} 45 50 100 50`); p.setAttribute('class', cls(l)); });
  $('inputs').innerHTML = links.map(l => `<div class="${cls(l)}"><dt>${l.name}</dt><dd>${esc(l.text)}${V.check.from[l.id] ? ', from ' + esc(V.check.from[l.id]) : ''}</dd></div>`).join('');
}
const pct = m => Math.min(100, Math.max(0, (m - 360) / 9.6)); // a time as a share of 06:00 to 22:00. The style sheet lays days out as columns, or as rows when it is narrow
const block = (a, b, cls, t, text = t, key = '') => { const at = pct(a), long = pct(b) - at; return long > 0 ? `<i${cls || b - a < 45 ? ` class="${cls}${b - a < 45 ? ' tiny' : ''}"` : ''} style="--at:${at}%;--long:${long}%" title="${esc(t)}"${key && ` data-bar="${key[0]}" data-at="${key[1]} ${a}"`}>${esc(text)}</i>` : ''; };
function drawWeek() {
  const spots = new Map([...$('week').querySelectorAll('[data-bar]')].map(b => [b.dataset.bar, { at: b.dataset.at, ...b.getBoundingClientRect().toJSON() }])), same = $('week').dataset.week === week, count = {};
  $('week').dataset.week = week;
  $('week').innerHTML = '<div class="axis" aria-hidden="true"><span>06:00</span><span>10:00</span><span>14:00</span><span>18:00</span><span>22:00</span></div>' + V.days.map(d => {
    const note = d.clash ? '<span class="clash">Doesn’t fit</span>' : d.past ? (d.min ? dur(d.min) : '') : [d.min ? dur(d.min).replaceAll(' ', '\u00a0') + (d.start != null ? ' at\u00a0' + hm(d.start) + (d.inside ? ', indoors' : '') : '') : '', d.strength ? 'Strength at\u00a0' + hm(d.strength.start) : '', d.commute ? `Cycling there and back, ${dur(d.commute).replaceAll(' ', '\u00a0')}` : '', d.locked ? 'Fixed by you' : ''].filter(Boolean).join('<br>');
    const on = open && d.date === sel, key = [d.kind + (count[d.kind] = (count[d.kind] ?? 0) + 1), d.date];
    return `<div class="day${d.date === sel ? ' sel' : ''}${d.today ? ' now' : ''}" data-day="${d.date}"><button class="pick" id="day-${d.date}" data-pick="${d.date}" aria-expanded="${on}"${d.today ? ' aria-current="date"' : ''}${d.past || !d.min || d.fixed ? '' : ' draggable="true"'}><span class="head"><span class="dn">${d.day.slice(0, 3)}<span>${day(d.date).getDate()}</span></span><span class="what"><strong>${esc(d.name)}</strong><span class="small">${note}</span></span></span><span class="track">${d.events.filter(e => !e.allDay).map(e => block(e.start, e.end, '', e.title)).join('')}${(d.trips ?? []).map(l => block(l.start, l.end, l.ride ? 's' : 'go-by', l.ride ? (l.home ? 'Cycling home' : 'Cycling there') : 'Travel', '')).join('')}${d.rides.map(r => block(r.start, r.start + r.min, r.hard ? 'h' : 's', r.name, hm(r.start))).join('')}${d.start != null ? block(d.start, d.start + d.min, d.hard ? 'h' : 's', d.name, hm(d.start), key) : ''}${d.strength ? block(d.strength.start, d.strength.start + d.strength.min, 'w', 'Strength') : ''}</span></button></div>${on ? editor(d) : ''}`;
  }).join('');
  if (!same || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  for (const b of $('week').querySelectorAll('[data-bar]')) { // rides slide to their new place
    const old = spots.get(b.dataset.bar), now = b.getBoundingClientRect(), x = old && old.left - now.left, y = old && old.top - now.top;
    if (old?.width && old.at !== b.dataset.at) b.animate([{ transform: `translate(${x}px,${y}px)`, zIndex: 2 }, { transform: 'none', zIndex: 2 }], { duration: 600, easing: 'cubic-bezier(.3,1,.4,1)' });
  }
}
function editor(d) {
  const later = d.date >= V.today, times = [];
  const swaps = V.days.filter(x => !x.past && !x.fixed && x.date !== d.date);
  const p = V.profile; for (let t = Math.ceil(p.earliest / 15) * 15; t < p.latest; t += 15) times.push(t);
  const tools = d.past ? '' : d.fixed ? '<p>This comes from your event goal. Change the date there to move it.</p>' : `<div class="row">
<label>Session<br><select id="swap" data-act="kind">${Object.entries(KINDS).map(([k, n]) => `<option value="${k}"${k === d.kind ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
${d.min ? `<label>Start<br><select id="start" data-act="start"><option value="">Best gap${d.start != null && d.wanted == null ? ', ' + hm(d.start) : ''}</option>${times.map(t => `<option value="${hm(t)}"${d.wanted === t ? ' selected' : ''}>${hm(t)}</option>`).join('')}</select></label>` : ''}
${d.min && swaps.length ? `<label>Swap with<br><select id="move" data-act="move"><option value="">Choose a day</option>${swaps.map(x => `<option value="${x.date}">${x.day}</option>`).join('')}</select></label>` : ''}</div>
<div class="row">${d.min ? `<button id="less" data-act="less"${d.min <= 20 ? ' disabled' : ''}>15 min shorter</button><button id="more" data-act="more"${d.min >= 420 ? ' disabled' : ''}>15 min longer</button><button id="skip" data-act="skip">Rest instead</button>` : ''}${d.locked ? '<button id="free" data-act="free">Let the plan decide</button>' : '<button id="keep" data-act="keep">Keep this fixed</button>'}${d.strength ? '<button id="nostr" data-act="nostr">Move strength elsewhere</button>' : d.noStrength ? '<button id="str" data-act="str">Allow strength here</button>' : ''}${d.steps.length ? '<button id="take-day" data-take>Send it to a device</button>' : ''}</div>`;
  return `<div class="edit"><h3>${show(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>${tools}<div><b>On your calendar</b>${d.events.length ? `<ul>${d.events.map(e => `<li><span>${e.allDay ? 'All day' : hm(e.start) + ' to ' + (e.end === 1440 ? 'midnight' : hm(e.end))} ${esc(e.title)}</span>${later ? `<span class="row"><label class="tick"><input type="checkbox" id="x-${esc(e.id)}" data-drain="${esc(e.id)}"${e.draining ? ' checked' : ''}>Draining</label>${V.profile.travel && !e.allDay ? `<label class="tick"><input type="checkbox" id="w-${esc(e.id)}" data-away="${esc(e.id)}"${e.away ? ' checked' : ''}>Away from home</label>` : ''}<button class="bare" data-drop="${esc(e.id)}" aria-label="${e.own ? 'Remove' : e.repeat ? 'Not this week:' : 'Ignore'} ${esc(e.title)}">${e.own ? 'Remove' : e.repeat ? 'Not this week' : 'Ignore'}</button></span>` : ''}</li>`).join('')}</ul>` : '<p>Nothing booked.</p>'}${d.ignored ? `<button class="bare" data-restore>Bring back ${many(d.ignored, 'ignored event')}</button>` : ''}</div>
${later ? `<form id="addev"><label for="evt">Add a commitment<input id="evt" maxlength="80" placeholder="Exam" required></label><label for="eva">From<input id="eva" type="time" value="18:00" required></label><label for="evb">To<input id="evb" type="time" value="19:00" required></label><button>Add</button><label class="tick" style="grid-column:1/-1"><input id="evh" type="checkbox"><span>It will be draining, so keep the riding easy</span></label>${V.profile.travel ? '<label class="tick" style="grid-column:1/-1"><input id="evw" type="checkbox"><span>It’s away from home, so keep travel time free</span></label>' : ''}<label class="tick" style="grid-column:1/-1"><input id="evr" type="checkbox"><span>It’s every ${d.day}</span></label></form>` : ''}</div>`;
}
const PHASE = { base: 'Base', build: 'Build', peak: 'Peak', taper: 'Taper' };
function drawSeason() {
  const s = V.season; $('seasonband').hidden = !s; if (!s) return;
  const top = Math.max(...s.weeks.map(w => w.hours)), now = s.weeks[0];
  $('seasonname').textContent = 'The way to ' + s.name;
  $('seasontext').textContent = `${V.goals.find(g => g.type === 'event' && g.date === s.date).progress}. You are in the ${PHASE[now.phase].toLowerCase()} phase${now.easy ? ', in an easier week' : ''}, aiming for about ${now.hours} hours${now.left === 0 ? ' plus the event' : ''}. Every fourth week is easier.`;
  $('season').innerHTML = s.weeks.map((w, i) => `<li class="${i ? '' : 'on'}${w.easy ? ' easy' : ''}" title="${show(w.monday, { day: 'numeric', month: 'short' })}: ${PHASE[w.phase]}, ${w.hours} hours${w.easy ? ', easier' : ''}"><i style="height:${w.hours / top * 128}px"></i><span>${!i || s.weeks[i - 1].phase !== w.phase ? PHASE[w.phase] : ''}</span></li>`).join('');
}
// The simple settings. Each says on its right what it is doing to this week.
function around() {
  const p = V.profile, put = (id, v) => { if (document.activeElement !== $(id) || $(id).matches('select')) $(id).value = v ?? ''; };
  put('a-town', p.place?.split(',')[0]); put('a-wet', p.wet ?? 'light'); put('a-dark', p.dark ? '1' : ''); put('a-in', !p.trainer ? 'no' : p.indoors ? 'always' : 'bad'); put('a-max', p.indoorMax ?? 120);
  put('a-travel', p.travel); put('a-cycle', p.cycleIn ? '1' : ''); put('a-early', hm(p.earliest)); put('a-late', hm(p.latest)); put('a-prefer', p.prefer); put('a-weekday', p.weekdayMax ?? 0);
  $('a-most').hidden = !p.trainer; $('a-cycle').disabled = !p.travel;
  for (const [k, t] of Object.entries(V.around)) $('e-' + k).textContent = t + '.';
  const span = l => l.length === 7 ? 'Every day' : l.length > 2 && l.at(-1) - l[0] === l.length - 1 ? `${DAYS[l[0]]} to ${DAYS[l.at(-1)]}` : l.map(d => DAYS[d]).join(', ');
  $('a-routine').innerHTML = V.routine.map(r => `<li><span>${esc(r.title)}, ${span(r.days)}, ${hm(r.start)} to ${hm(r.end)}</span><button class="bare" data-routine="${r.id}" aria-label="Remove ${esc(r.title)}">Remove</button></li>`).join('');
  $('e-routine').textContent = V.routine.length ? 'Kept free every week. Pick a day in your week to skip one.' : 'Nothing yet. Rides go anywhere your calendar is free.';
  if (places.length > 1 && p.place) $('e-town').insertAdjacentHTML('beforeend', `<br>Using ${esc(p.place)}. <label for="a-other">Wrong one?</label> <select id="a-other"><option value="">Pick another</option>${places.map((x, i) => x.name === p.place ? '' : `<option value="${i}">${esc(x.name)}</option>`).join('')}</select>`);
}
const useTown = x => change({ op: 'profile', lat: x.lat, lon: x.lon, place: x.name });
async function findTown(q) {
  places = [];
  if (!q) return change({ op: 'profile', lat: null });
  const found = await run(() => api('places?q=' + encodeURIComponent(q), { method: 'GET' })); if (!found) return;
  if (!found.length) { $('e-town').textContent = 'No match. Try a bigger town nearby.'; return; }
  places = found; await useTown(found[0]);
}
function goals() {
  const typing = $('goals').contains(document.activeElement) && document.activeElement.matches('input');
  if (typing && $('goals').children.length === V.goals.length) { V.goals.forEach(g => { const p = $('p-' + g.id); if (p) p.textContent = g.progress; }); return; }
  const num = (g, a, b, st) => `<input type="number" id="t-${g.id}" data-goal="${g.id}" data-f="target" min="${a}" max="${b}" step="${st}" value="${g.target ?? ''}" aria-label="${g.type === 'ftp' ? 'FTP target' : 'Target'}">`;
  const F = {
    hours: g => `Ride ${num(g, 1, 25, .5)} hours a week`, ftp: g => `Get stronger${g.target == null ? '. FTP target, if you know yours:' : ', with an FTP of'} ${num(g, 80, 500, 1)} W`, rest: g => `Rest at least ${num(g, 0, 5, 1)} days a week`, strength: g => `${num(g, 1, 3, 1)} strength sessions a week`, long: g => `One long ride of ${num(g, 1, 8, .5)} hours`,
    event: g => `<input type="text" id="n-${g.id}" data-goal="${g.id}" data-f="name" maxlength="80" value="${esc(g.name)}" aria-label="Event name"><input type="date" id="d-${g.id}" data-goal="${g.id}" data-f="date" value="${esc(g.date)}" aria-label="Event date"><input type="time" id="b-${g.id}" data-goal="${g.id}" data-f="start" value="${hm(g.start ?? 540)}" aria-label="Start time"><span>for about</span><input type="number" id="h-${g.id}" data-goal="${g.id}" data-f="hours" min=".5" max="12" step=".25" value="${(g.minutes ?? 240) / 60}" aria-label="Length in hours"><span>hours</span><select id="f-${g.id}" data-goal="${g.id}" data-f="flat" aria-label="Terrain"><option value="">Hilly</option><option value="1"${g.flat ? ' selected' : ''}>Mostly flat</option></select>`,
    own: g => `<input type="text" id="n-${g.id}" data-goal="${g.id}" data-f="name" maxlength="160" value="${esc(g.name)}" aria-label="Your goal">`,
  };
  $('goals').innerHTML = V.goals.map((g, i) => `<li><button data-up="${g.id}" id="u-${g.id}" aria-label="Move goal up"${i ? '' : ' disabled'} style="padding:0">↑</button><div class="f">${F[g.type](g)}</div><span class="p" id="p-${g.id}">${esc(g.progress)}</span><button class="bare" data-del="${g.id}">Remove</button></li>`).join('') || '<li style="display:block">No goals yet. The plan is using about 5 hours a week.</li>';
}

const HELLO = 'Tell me what you’re aiming for and what your week looks like. I’ll suggest changes, and you decide whether to use them.';
const CHIPS = ['Build a plan with me, ask me what you need', 'I slept badly and my legs are heavy', 'I have less time to ride this week', 'Why is this week planned like this?'];
// Without an AI the app only knows common requests, so it offers those.
const QUICK_HELLO = 'Tell me what’s going on this week, such as a bad night, an exam or less time. I’ll suggest changes, and you decide whether to use them.';
const QUICK_CHIPS = ['Exam on Friday 9 to 12, keep Thursday easy', 'I slept 5 hours and my legs are heavy', 'I can ride 4 hours this week', 'Why is today planned like this?'];
const talks = () => V.ai && !V.aiAsk; // with an AI, and agreed to where that is needed
const chips = () => (talks() ? CHIPS : QUICK_CHIPS).map((c, i) => `<button type="button" id="chip-${i}" data-chip>${c}</button>`).join('');
function log() {
  $('chatname').textContent = talks() ? 'Plan with the AI' : 'Tell the planner'; $('toai').textContent = talks() ? 'Ask the AI' : 'Tell the planner'; $('chat').setAttribute('aria-label', $('chatname').textContent);
  const offers = chips(); if ($('chips').dataset.html !== offers) { $('chips').innerHTML = offers; $('chips').dataset.html = offers; }
  const list = [{ who: 'ai', text: talks() ? HELLO : QUICK_HELLO }, ...V.messages, ...(busy ? [{ who: 'me', text: pending }] : [])], L = $('log');
  const html = list.map(m => {
    const offer = !m.notes ? '' : `<div class="offer"><b>${{ open: 'Suggested changes', used: 'Applied', no: 'Not used' }[m.state]}</b><ul>${m.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>${m.state !== 'open' ? '' : `<div><b>What would move</b>${m.moves.length ? '<ul>' + m.moves.map(c => `<li>${c.next ? 'Next ' : ''}${c.day}: ${esc(c.to)}</li>`).join('') + '</ul>' : '<p>The sessions stay the same.</p>'}</div><div class="row"><button class="go" data-use="${m.id}">Apply</button><button data-no="${m.id}">No thanks</button></div>`}</div>`;
    return `<div class="msg ${m.who === 'me' ? 'me' : ''}">${esc(m.text)}</div>${offer}`;
  }).join('') + (busy ? '<div class="msg small">Thinking about your week…</div>' : '');
  if (L.dataset.html !== html) { L.innerHTML = html; L.dataset.html = html; L.scrollTop = 1e6; }
  $('chips').style.display = V.messages.length || busy ? 'none' : '';
  $('send').disabled = !!busy; $('stop').hidden = !busy; $('clear').hidden = !V.messages.length || !!busy;
  if (V.aiAsk && $('agree').hidden) { $('g-titles').checked = V.aiTitles; $('agree').open = !V.messages.length; }
  $('agree').hidden = !V.aiAsk;
  if (V.aiAsk && !$('ainote').textContent) $('ainote').textContent = 'Until you turn on the AI, common requests are answered on this computer and nothing is sent.';
  if (!V.ai && !V.aiAsk && !$('ainote').textContent) $('ainote').innerHTML = 'This works on your computer without an AI, so it only knows common requests. For a real conversation, add an AI in <a href="#settings">Settings</a>. Some are free.';
  if (V.ai && $('ainote').querySelector('a')) $('ainote').textContent = '';
  if (V.ai && !V.aiAsk && V.withheld.length && !$('ainote').textContent) $('ainote').innerHTML = `Not shared with the AI: ${V.withheld.map(esc).join(', ')}. See <a href="#settings">Settings</a>.`;
}
async function send(text) {
  text = text.trim(); if (!text || busy) return;
  const c = busy = new AbortController(); pending = text; $('say').value = ''; $('ainote').textContent = ''; log();
  try { const v = await api('chat', { body: { week, text }, signal: c.signal }); busy = null; take(v); } catch (e) {
    busy = null; $('say').value = text;
    if (e.name !== 'AbortError') { if (e.code === 'ai_key') $('ainote').innerHTML = esc(e.message) + ' <a href="#settings">Open Settings</a>'; else $('ainote').textContent = e.message + ' Your message is still here.'; }
    log();
  }
}

// ---- Rides
const drawRides = r => {
  const bikes = r.rides.filter(x => x.bike), monday = plus(r.today, -((day(r.today).getDay() + 6) % 7));
  const weeks = Array.from({ length: 8 }, (_, i) => { const a = plus(monday, (i - 7) * 7), b = plus(a, 7); return { a, h: bikes.filter(x => x.date >= a && x.date < b).reduce((t, x) => t + x.min, 0) / 60 }; }), top = Math.max(...weeks.map(w => w.h), 1);
  $('loadsum').textContent = !r.rides.length ? 'No rides yet. Import ride files, add one by hand or ' + (TESTERS ? 'watch a folder' : 'connect a service') + ' in Settings.' : r.load.state ? `Your load is ${r.load.week} over the last 7 days, ${{ light: 'lighter than', usual: 'close to', heavy: 'heavier than' }[r.load.state]} your usual week of ${r.load.usual}.` : `Your load is ${r.load.week} over the last 7 days. Three weeks of rides are needed before it can be compared.`;
  $('bars').innerHTML = r.rides.length ? weeks.map((w, i) => `<div><span class="small">${i === 7 ? 'This week' : show(w.a, { day: 'numeric', month: 'short' })}</span><span><i style="width:${w.h / top * 100}%"></i>${w.h.toFixed(1)} h</span></div>`).join('') : '';
  $('ridelist').innerHTML = r.rides.slice(0, 200).map(x => `<div class="ride"><span>${show(x.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span><b>${esc(x.name)}</b><span>${dur(x.min)}${x.km ? `, ${x.km} km` : ''}, load ${x.load} from ${x.by}${x.bike ? '' : ', not a ride'}</span><button class="bare" data-ride="${x.id}" aria-label="Remove ${esc(x.name)}">Remove</button>${x.review != null ? `<div class="rev"><p>${esc(x.review)}</p><span class="row"><select data-felt="${x.id}" aria-label="How it felt"><option value="">How did it feel?</option>${[['easy', 'Felt easy'], ['steady', 'Felt steady'], ['hard', 'Felt hard']].map(([v, n]) => `<option value="${v}"${x.effort === v ? ' selected' : ''}>${n}</option>`).join('')}</select>${x.hidden ? '<a class="small" href="#settings">Not shared with the AI</a>' : `<button data-review="${esc(x.name)}|${x.date}">Ask the AI</button>`}</span></div>` : ''}</div>`).join('');
  $('found').innerHTML = r.suggested.map(f => `<div class="row gap"><p><b>${esc(f.name.split(/,| through/)[0])} rides are on this computer</b><br><span class="small">Bring them in once and new ones follow by themselves while LegRoom is open.</span></p><button class="go" data-watch="${esc(f.path)}">Bring them in</button></div>`).join('');
  $('r-date').max = r.today; if (!$('r-date').value) $('r-date').value = r.today;
};
// ---- Science
let S;
const meter = l => `<span class="level"><i aria-hidden="true">${['weak', 'some', 'good'].map((_, i) => `<b class="${i < { ours: 0, weak: 1, some: 2, good: 3 }[l] ? 'on' : ''}"></b>`).join('')}</i>${S.levels[l][0]}</span>`;
const science = () => run(async () => {
  if (!S) {
    S = await api('science', { method: 'GET' });
    $('sci').innerHTML = `<p>Most studies are small, and many of the people in them were trained men. Results may differ for you. None of this is medical advice.</p>
<dl class="levels">${Object.entries(S.levels).map(([k, [, t]]) => `<div><dt>${meter(k)}</dt><dd class="small">${t}</dd></div>`).join('')}</dl>
${S.topics.map(t => `<article id="science-${t.id}" tabindex="-1"><div><h2>${t.title}</h2>${meter(t.level)}${t.who ? `<p class="small">Studied in: ${t.who}</p>` : ''}</div><div class="stack">
<div><h3>What the app does</h3><p>${t.does}</p></div>${t.found ? `<div><h3>What studies found</h3><p>${t.found}</p></div>` : ''}<div><h3>What we can’t be sure of</h3><p>${t.unsure}</p></div>
${t.sources.length ? `<div><h3>Sources</h3><ul>${t.sources.map(s => `<li><a href="${s.url}" target="_blank" rel="noreferrer">${s.authors}, ${s.year}</a>. ${s.about}. <span class="small">${s.full ? 'Full paper checked.' : 'Only the summary checked.'}</span></li>`).join('')}</ul></div>` : ''}</div></article>`).join('')}
<p class="small">Papers were found through PubMed and checked in ${S.checked}. Several are pooled reviews of earlier studies.</p>`;
  }
  const at = $(location.hash.slice(1));
  for (const a of $('sci').querySelectorAll('article')) a.classList.toggle('at', a === at);
  if (at) { at.scrollIntoView(); at.focus({ preventScroll: true }); }
});

// ---- Trends
let T = null;
function chart(id, dates, lines, unit, zero = true) {
  const box = $(id), vals = lines.flatMap(l => l.data).filter(v => v != null);
  if (vals.length < 2) { box.innerHTML = '<p class="small">Not enough data yet.</p>'; return; }
  const w = box.clientWidth, h = 220, L = 36, R = 12, B = 24, lo0 = zero ? 0 : Math.min(...vals), hi0 = Math.max(...vals);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find(s => (hi0 - lo0) / s <= 4) ?? 500, lo = Math.floor(lo0 / step) * step, hi = Math.max(lo + step, Math.ceil(hi0 / step) * step);
  const X = i => L + i / Math.max(1, dates.length - 1) * (w - L - R), Y = v => 10 + (hi - v) / (hi - lo) * (h - 10 - B);
  const path = d => { let s = '', up = true; d.forEach((v, i) => { if (v == null) { up = true; return; } s += `${up ? 'M' : 'L'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; up = false; }); return s; };
  let ticks = ''; for (let v = lo; v <= hi; v += step) ticks += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  const lone = l => l.data.map((v, i) => v != null && l.data[i - 1] == null && l.data[i + 1] == null ? `<circle cx="${X(i)}" cy="${Y(v)}" r="2.5" fill="${l.color}"/>` : '').join('');
  box.innerHTML = `<div class="tip small" aria-live="polite"></div><svg viewBox="0 0 ${w} ${h}" role="img" tabindex="0" aria-label="${lines.map(l => l.name).join(' and ')} by day. Use the arrow keys to read values.">${ticks}<text x="${L}" y="${h - 4}">${show(dates[0], { day: 'numeric', month: 'short' })}</text><text x="${w - R}" y="${h - 4}" text-anchor="end">${show(dates.at(-1), { day: 'numeric', month: 'short' })}</text>${lines.map(l => `<path d="${path(l.data)}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${lone(l)}`).join('')}<g class="at"></g></svg>
<details><summary>Show as a table</summary><div style="overflow-x:auto;max-height:300px"><table><tr><th>Date</th>${lines.map(l => `<th>${l.name}</th>`).join('')}</tr>${dates.map((d, i) => lines.some(l => l.data[i] != null) ? `<tr><td>${show(d, { day: 'numeric', month: 'short' })}</td>${lines.map(l => `<td>${l.data[i] ?? ''}</td>`).join('')}</tr>` : '').reverse().join('')}</table></div></details>`;
  const svg = box.querySelector('svg'), tip = box.querySelector('.tip'), at = box.querySelector('.at'); let cur = dates.length - 1;
  const see = i => { cur = Math.min(dates.length - 1, Math.max(0, i)); tip.innerHTML = `${show(dates[cur], { weekday: 'short', day: 'numeric', month: 'short' })}: ` + lines.map(l => `<b>${l.data[cur] == null ? 'no data' : l.data[cur] + unit}</b>${lines.length > 1 ? ' ' + l.name.toLowerCase() : ''}`).join(', '); at.innerHTML = `<line x1="${X(cur)}" x2="${X(cur)}" y1="10" y2="${h - B}" stroke="var(--mute)"/>` + lines.map(l => l.data[cur] == null ? '' : `<circle cx="${X(cur)}" cy="${Y(l.data[cur])}" r="5" fill="${l.color}" stroke="var(--bg)" stroke-width="2"/>`).join(''); };
  svg.onpointermove = svg.onpointerdown = e => see(Math.round((e.clientX - svg.getBoundingClientRect().left - L) / (w - L - R) * (dates.length - 1)));
  svg.onkeydown = e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); see(cur + (e.key === 'ArrowLeft' ? -1 : 1)); } };
  see(cur);
}
function drawTrends() {
  const t = T, s = t.series, last = s.at(-1), e = t.ftp.estimate, mean = (k, n) => { const v = t.days.slice(-n).map(d => d[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  $('formtext').textContent = !last ? 'Import some rides and this fills in.' : `Fitness ${Math.round(last.fitness)}, fatigue ${Math.round(last.fatigue)}, form ${t.form > 0 ? '+' : ''}${t.form}. ${t.form < -25 ? 'You are carrying a lot of fatigue.' : t.form < -5 ? 'You are carrying some fatigue.' : t.form <= 10 ? 'You are balanced.' : 'You are fresh.'}${t.history < 42 ? ' These need about six weeks of rides to settle.' : ''}`;
  chart('c-fit', s.map(x => x.date), [{ name: 'Fitness', color: 'var(--c1)', data: s.map(x => x.fitness) }, { name: 'Fatigue', color: 'var(--c2)', data: s.map(x => x.fatigue) }], '');
  const dates = t.days.map(d => d.date), a = mean('sleep', 7), b = mean('sleep', 60), c = mean('hrv', 7), d = mean('hrv', 60);
  $('sleeptext').textContent = a == null ? 'From your check-ins, or from a connected service.' + (t.sleepFrom.length ? ` Includes nights from ${t.sleepFrom.join(' and ')}.` : '') : `${a.toFixed(1)} hours a night this week, ${b.toFixed(1)} over two months.${t.sleepFrom.length ? ` Includes nights from ${t.sleepFrom.join(' and ')}.` : ''}`;
  $('hrvtext').textContent = c == null ? (t.hrvFrom ? `From ${t.hrvFrom}, with no nights this week.` : TESTERS ? 'There is no HRV data in this version.' : 'Comes from Garmin, Polar or WHOOP.') : `${t.hrvFrom}: ${Math.round(c)} ms this week, ${Math.round(d)} ms over two months.`;
  chart('c-sleep', dates, [{ name: 'Sleep', color: 'var(--c1)', data: t.days.map(d => d.sleep) }], ' h'); chart('c-hrv', dates, [{ name: 'HRV', color: 'var(--c1)', data: t.days.map(d => d.hrv) }], ' ms', false);
  const up = e && (!t.ftp.now || Math.abs(e.watts - t.ftp.now) >= Math.max(4, t.ftp.now * .02));
  $('ftpbox').innerHTML = !e ? '' : `<p><b>FTP estimate: ${e.watts} W</b>${t.ftp.now ? `, and your setting is ${t.ftp.now} W` : ''}. From your best 20 minutes (${e.best20} W) on ${show(e.date, { day: 'numeric', month: 'long' })}${e.by ? ', recorded by ' + e.by : ''}. <a href="#science-ftp">How close is it?</a> ${up && t.ftp.now && e.watts < t.ftp.now ? 'It can read low if you haven’t ridden flat out lately.' : ''}</p>${up ? `<button class="go" data-ftp="${e.watts}">Use ${e.watts} W</button>` : ''}`;
}
let sized; addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(() => { if (T && !$('v-trends').hidden) drawTrends(); }, 150); });
const trends = () => run(async () => { T = await api('trends', { method: 'GET' }); drawTrends(); });
// ---- Settings
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? many(m, 'minute') + ' ago' : m < 1440 ? many(Math.round(m / 60), 'hour') + ' ago' : many(Math.round(m / 1440), 'day') + ' ago'; };
function drawSettings(s) {
  $('feeds').innerHTML = s.feeds.map(f => `<li><span><b>${esc(f.name)}</b><br><span class="small">${f.link ? `${esc(f.host)}, updated ${ago(f.fetched)}` : 'From a file, so it won’t update by itself'}${f.error ? `<br><span class="clash">${esc(f.error)}</span>` : ''}</span></span><button class="bare" data-feed="${f.id}">Remove</button></li>`).join('') + (s.feeds.some(f => f.link) ? '<li><button id="f-all">Update now</button></li>' : '');
  drawServices(s); drawLink(s.link);
  if (V) { V.ai = s.ai.ready; V.aiAsk = s.ai.ask; V.aiTitles = s.ai.titles; V.withheld = s.sources.filter(x => (x.on || x.stored) && !x.sharing).map(x => x.name); $('ainote').textContent = ''; log(); }
  const ai = s.ai.options.find(o => o.id === s.ai.provider), focus = document.activeElement?.id;
  const inc = s.ai.options.find(o => o.included), own = s.ai.options.filter(o => !o.included), mine = !ai.included;
  $('a-inc').hidden = !inc; $('a-use').hidden = !mine && s.ai.ask === false; $('a-stop').hidden = mine || s.ai.ask; $('a-titles').checked = s.ai.titles;
  if (inc) { $('a-incstate').textContent = mine ? `You’re using ${ai.name}.` : s.ai.ask ? 'An AI is included, with no key or account. Nothing is sent until you agree to it.' : 'You’re using the included AI. There’s nothing to set up.'; $('a-incdata').textContent = `${inc.about} ${inc.data}`; $('a-use').textContent = mine ? 'Use the included AI' : 'See what it’s sent'; }
  if (!inc || mine) $('a-own').open = true;
  $('a-list').innerHTML = own.map(o => `<label><input type="radio" name="ai" id="ai-${o.id}" value="${o.id}"${o === ai ? ' checked' : ''}><span><b>${esc(o.name)}</b><em>${esc(o.price)}</em></span></label>`).join('');
  if (focus?.startsWith('ai-')) $(focus)?.focus();
  for (const id of ['a-key', 'a-off']) $(id).closest(id === 'a-key' ? 'label' : '.row').hidden = !mine;
  if (!mine) $('a-state').textContent = ''; else $('a-state').innerHTML = `${esc(ai.about)} ${esc(ai.data)} ${ai.key ? '' : s.ai.ready ? 'Using the Claude sign-in found on this computer.' : `<a href="${ai.keys}" target="_blank" rel="noreferrer">Get your ${esc(ai.who)} key</a>`}`;
  $('a-label').textContent = ai.who + ' API key'; $('a-off').hidden = !ai.key; $('a-key').placeholder = ai.key ? 'Saved' : '';
  const p = s.profile; $('m-ftp').value = p.ftp ?? ''; $('m-hr').value = p.maxHr ?? ''; $('m-power').checked = p.power; $('m-level').value = p.level ?? '';
}
// ---- Connected services
const HOW = {
  garmin: { gives: 'Sleep, HRV and rides.', help: 'Make a personal key at <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noreferrer">Garmin Connect</a>. It is for your own, non-commercial use, and Garmin says not to share it.' },
  intervals: { gives: 'Only worth connecting if you already use it. It brings in rides from other services and can take your sessions. You don’t need it to get sessions onto a device.', help: 'Your key is near the bottom of <a href="https://intervals.icu/settings" target="_blank" rel="noreferrer">intervals.icu settings</a>, under Developer Settings. Rides that reached it from Strava or Garmin are skipped, and so are sleep and HRV, because it doesn’t say where they came from. Rides from Wahoo shape your plan but never go to an AI.' },
  polar: { gives: 'Sleep, HRV and new rides.', help: 'Make a client at <a href="https://admin.polaraccesslink.com" target="_blank" rel="noreferrer">Polar AccessLink</a>. Use this as the redirect address, then paste what Polar gives you. Polar only sends rides you upload after connecting.' },
  whoop: { gives: 'Sleep and HRV. These shape your plan and never go to an AI, because WHOOP’s terms aren’t clear about it.', help: 'Make an app at <a href="https://developer.whoop.com" target="_blank" rel="noreferrer">WHOOP Developer</a> with the recovery, sleep and offline permissions. Use this as the redirect address, then paste what WHOOP gives you.' },
};
function drawServices(s) {
  const box = $('conns'), ai = s.ai.options.find(o => o.id === s.ai.provider);
  if (!box.children.length) box.innerHTML = s.sources.map(x => `<details id="c-${x.id}"${x.id === 'garmin' ? ' open' : ''}><summary>${x.name} <em></em></summary><div class="stack"><p>${HOW[x.id].gives}</p><p class="state"></p>
<form class="stack" data-connect="${x.id}">${x.type === 'key' ? `<label>${x.id === 'garmin' ? 'Personal API key' : 'API key'}<input id="k-${x.id}" type="password" autocomplete="off"></label>` : `<label>Redirect address<input id="r-${x.id}" readonly value="http://localhost:${location.port || 80}/connect/${x.id}"></label><label>Client ID<input id="i-${x.id}" autocomplete="off" spellcheck="false"></label><label>Client secret<input id="k-${x.id}" type="password" autocomplete="off"></label>`}<p class="small">${HOW[x.id].help}</p><div class="row"><button class="go">${x.type === 'key' ? 'Save and sync' : 'Connect'}</button></div></form>
<div class="row"><button data-sync="${x.id}">Sync now</button><button class="bare" data-off="${x.id}">Disconnect and delete its data</button></div><p class="small">Your FTP and fixed days stay as they are.</p>
${x.id === 'intervals' ? '<div id="sendbox" class="stack"><button class="go" id="i-send">Send my sessions to intervals.icu</button><label class="tick"><input type="checkbox" id="i-auto"><span>Keep them up to date whenever my plan changes</span></label><p id="i-state" class="small"></p><p class="small">Sends this week and next. It can pass them on to a Garmin or Wahoo: connect that in intervals.icu settings and tick “Upload planned workouts”. Only sessions sent from here are changed or removed.</p></div>' : ''}
${x.ai === 'ask' ? `<label class="tick"><input type="checkbox" id="ai-on-${x.id}" data-share="${x.id}"><span>Let <span class="who"></span> use this when I ask it something</span></label><p class="small no"></p>` : ''}</div></details>`).join('');
  for (const x of s.sources) {
    const c = $('c-' + x.id), q = k => c.querySelector(k), found = [x.nights && many(x.nights, 'night') + ' of sleep', x.hrv && many(x.hrv, 'HRV reading'), x.rides && (x.rides === 1 ? '1 new activity' : x.rides + ' new activities')].filter(Boolean);
    q('summary em').textContent = x.on ? x.error ? 'Needs attention' : 'Connected' : x.borrowed ? 'From your iPhone' : x.stored ? 'Disconnected, data kept' : '';
    q('.state').innerHTML = x.busy ? 'Syncing…' : x.error ? `<span class="clash">${esc(x.error)}</span>` : x.borrowed ? 'Connected on your iPhone, which shares it with this computer.' : !x.on ? 'Not connected.' : x.ok ? `Synced ${ago(x.ok)}. ${found.length ? 'Found ' + found.join(', ') + '.' : 'Nothing new.'}${x.left ? ` Skipped ${x.left} that came from Garmin, Strava or an unnamed service.` : ''}` : 'Saved, not synced yet.';
    q('form').hidden = x.on && !x.error; q('[data-sync]').hidden = !x.on; q('[data-off]').hidden = !x.on && !x.stored;
    if (x.ai === 'ask') { q('.tick:has([data-share])').hidden = q('.no').hidden = !x.on && !x.stored; q('[data-share]').checked = x.sharing; q('[data-share]').disabled = !ai.garmin; q('.who').textContent = ai.who; q('.no').textContent = ai.included ? 'Never goes to the included AI. To share it, use your own key with Groq, OpenAI or Claude.' : ai.garmin ? 'Off unless you turn it on, and off again if you change to another AI company. When off, the AI is sent a plan worked out without this data, and earlier chat is no longer sent.' : `Not available with ${ai.name}, because what you send may be used for training. Groq, OpenAI and Claude can use it.`; }
  }
  if ($('sendbox')) { $('sendbox').hidden = !s.sources.find(x => x.id === 'intervals').on; $('i-auto').checked = s.sent.auto; }
  if ($('i-state')) $('i-state').innerHTML = s.sent.error ? `<span class="clash">${esc(s.sent.error)}</span>` : s.sent.at ? `Sent ${many(s.sent.count, 'session')} ${ago(s.sent.at)}.` : '';
  $('d-sum').textContent = s.folders.length ? many(s.folders.length, 'folder') : ''; $('d-scan').hidden = !s.folders.length;
  $('d-list').innerHTML = s.folders.map(f => `<li><span><b>${esc(f.path)}</b><br><span class="small">${f.error ? `<span class="clash">${esc(f.error)}</span>` : `${many(f.rides ?? 0, 'ride')} added, checked ${ago(f.checked)}${f.bad ? `, ${many(f.bad, 'file')} couldn’t be used` : ''}`}</span></span><button class="bare" data-unwatch="${esc(f.path)}">Stop watching</button></li>`).join('') + s.suggested.map(f => `<li><span><b>${esc(f.name)}</b><br><span class="small">Found at ${esc(f.path)}</span></span><button data-watch="${esc(f.path)}">Watch</button></li>`).join('');
  clearTimeout(drawServices.t); if (s.sources.some(x => x.busy)) drawServices.t = setTimeout(() => settings('settings', { method: 'GET' }), 1500);
}
// ---- One plan on the phone too. While they are linked, the page looks now and then for what the phone has changed.
let linkRev = null, linkTimer, linkCode = '';
function drawLink(l) {
  const met = l.on && !l.code, moved = linkRev != null && l.rev !== linkRev; linkRev = l.rev;
  if (l.picture) { linkCode = l.code; $('l-qr').setAttribute('viewBox', `0 0 ${l.picture.size} ${l.picture.size}`); $('l-qr').innerHTML = `<path d="${l.picture.path}"/>`; }
  if (linkCode && !l.code) { linkCode = ''; toast(met ? 'Your iPhone is linked.' : 'That code has run out.'); }
  $('sync').hidden = !l.here; $('l-code').hidden = !linkCode; $('l-on').hidden = !!linkCode; $('l-cancel').hidden = !linkCode; $('l-off').hidden = !l.on || !!linkCode;
  $('l-on').textContent = l.on ? 'Link a different iPhone' : 'Link my iPhone';
  $('l-state').textContent = met ? `Linked to your ${l.name || 'iPhone'}. Last synced ${ago(l.at)}.` : l.code ? 'Waiting for your iPhone.' : 'See and change the same plan on both. It is off until you turn it on, and needs no account.';
  clearTimeout(linkTimer); if (l.on || l.code) linkTimer = setTimeout(lookLink, l.code ? 1500 : 8000);
  if (moved) freshen();
}
const lookLink = () => api('link', { method: 'GET' }).then(drawLink, () => {});
const CAL = {
  outlook: ['https://outlook.office365.com/…/calendar.ics', 'Open Outlook in your browser, then Settings, Calendar, Shared calendars. Under Publish a calendar, pick yours, choose Can view all details, press Publish and copy the ICS link. Anyone with that link can see the calendar. Some universities switch this off. If yours does, export the calendar and use a file.'],
  google: ['https://calendar.google.com/calendar/ical/…/basic.ics', 'On a computer, open Google Calendar, then Settings. Pick your calendar on the left, choose Integrate calendar and copy the Secret address in iCal format. Keep it private. A work or university account may not show it.'],
  apple: ['webcal://p00-caldav.icloud.com/published/…', 'Go to icloud.com/calendar, press the information button next to your calendar, turn on Public Calendar and copy the link. Anyone with that link can see the calendar, so you may prefer a separate one for things to plan around.'],
  other: ['https://…/calendar.ics', 'Look for an ICS, iCal or webcal link in the calendar’s sharing settings. University timetables often have one. You can also use an .ics file.'],
};
const calKind = () => { const [link, how] = CAL[$('f-kind').value]; $('f-url').placeholder = link; $('f-how').textContent = how; };
calKind();

const settings = (path, o) => run(async () => { const s = await api(path, o); drawSettings(s); return s; });

function route() {
  const v = !V.setup ? 'setup' : ['rides', 'trends', 'science', 'settings'].includes(location.hash.slice(1).split('-')[0]) ? location.hash.slice(1).split('-')[0] : 'plan';
  for (const n of ['setup', 'plan', 'rides', 'trends', 'science', 'settings']) $('v-' + n).hidden = n !== v;
  $('tabs').hidden = !V.setup; document.body.dataset.view = v;
  for (const a of $('tabs').children) a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  return v;
}
addEventListener('hashchange', async () => {
  const v = route(); scrollTo(0, 0);
  if (v === 'rides') run(async () => drawRides(await api('rides', { method: 'GET' })));
  if (v === 'trends') trends();
  if (v === 'science') science();
  if (v === 'settings') settings('settings', { method: 'GET' });
  if (v === 'plan') load(week);
});

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const D = b.dataset, id = b.id;
  if (D.pick) { open = sel === D.pick ? !open : true; sel = D.pick; V.changed = undefined; render(); }
  else if (id === 'prev' || id === 'next') load(plus(week, id === 'prev' ? -7 : 7));
  else if (id === 'now') load();
  else if (id === 'undo') run(async () => take(await api('undo', { body: { week } })));
  else if ('start' in D) session.start(picked(), V.ways);
  else if ('take' in D) session.open({ ...picked(), ftp: V.profile.power ? V.profile.ftp : null }, V.ways);
  else if (id === 'news-ok') run(async () => { take(await api('news', { body: { week } })); $('weekname').focus?.(); });
  else if (id === 'resend') { b.disabled = true; const { to, by } = V.outdated; run(async () => { const r = await (to === 'garmin' ? api('device', { body: { by } }) : api('outbox', { body: { to } })); toast(session.sentNote(to, r)); await load(week); }).then(() => { b.disabled = false; }); }
  else if (id === 'toai') $('chat').scrollIntoView();
  else if (D.act) {
    const d = picked();
    if (D.act === 'less') pin(d, { minutes: Math.max(20, d.min - 15) });
    if (D.act === 'more') pin(d, { minutes: d.min + 15 });
    if (D.act === 'skip') change({ op: 'set_session', date: d.date, kind: 'rest' });
    if (D.act === 'keep') pin(d);
    if (D.act === 'nostr') change({ op: 'skip_strength', date: d.date });
    if (D.act === 'str') change({ op: 'allow_strength', date: d.date });
    if (D.act === 'free') change({ op: 'free_day', date: d.date });
  }
  else if (D.drop) change({ op: 'remove_event', id: D.drop });
  else if ('restore' in D) change({ op: 'restore_events', date: sel });
  else if (D.routine) change({ op: 'remove_routine', id: D.routine });
  else if (id === 'hrv-ask') change({ op: 'profile', hrv: !V.askHrv });
  else if (D.up) change({ op: 'raise_goal', id: D.up });
  else if (D.del) change({ op: 'remove_goal', id: D.del });
  else if (id === 'addgoal') {
    const t = $('newgoal').value, target = { hours: 6, ftp: V.profile.ftp && !V.profile.ftpFrom ? V.profile.ftp + 15 : null, long: 3, rest: 1, strength: 2 }[t], had = !['event', 'own'].includes(t) && V.goals.find(g => g.type === t);
    const go = () => { const g = V.goals.findLast(g => g.type === t), f = g && ($('n-' + g.id) ?? $('t-' + g.id)); f?.focus(); f?.select?.(); };
    if (had) go(); else change({ op: 'add_goal', type: t, target, name: t === 'own' ? 'My goal' : 'My event' }).then(go);
  }
  else if ('chip' in D) send(b.textContent);
  else if (D.use || D.no) run(async () => take(await api('chat/' + (D.use || D.no), { body: { week, use: !!D.use } })));
  else if (id === 'stop') busy?.abort();
  else if (id === 'clear') run(async () => take(await api('chat?week=' + week, { method: 'DELETE' })));
  else if (D.ride) run(async () => drawRides(await api('rides/' + D.ride, { method: 'DELETE' })));
  else if (D.feed) settings('feeds/' + D.feed, { method: 'DELETE' });
  else if (id === 'f-all') settings('feeds/refresh');
  else if (D.off) { const n = b.closest('details').querySelector('summary').firstChild.textContent.trim(); settings('sources/' + D.off, { method: 'DELETE' }).then(s => s && toast(`${n} is disconnected and its data is deleted${s.chatCleared ? ', with the chat that used it' : ''}.`)); }
  else if (D.sync) sync(D.sync);
  else if (id === 'i-send') { b.disabled = true; settings('send', { body: {} }).then(s => { b.disabled = false; s ? toast('Sent.') : settings('settings', { method: 'GET' }); }); }
  else if (id === 'l-on') run(async () => drawLink(await api('link', { body: {} })));
  else if (id === 'l-cancel') run(async () => { linkCode = ''; drawLink(await api('link?only=code', { method: 'DELETE' })); });
  else if (id === 'l-off') run(async () => { drawLink(await api('link', { method: 'DELETE' })); toast('Syncing has stopped. Each device keeps its own plan. For up to 30 days this computer still listens for your iPhone, to tell it to remove the data it was lent.'); });
  else if (id === 'l-copy') navigator.clipboard.writeText(linkCode).then(() => toast('Copied. Paste it in the iPhone app.'), () => toast('That couldn’t be copied.'));
  else if (D.watch) watch(D.watch);
  else if (D.unwatch) settings('folders', { method: 'DELETE', body: { path: D.unwatch } });
  else if (id === 'd-scan') settings('folders/scan');
  else if (D.ftp) run(async () => { take(await api('estimate', { body: { week } })); await trends(); });
  else if (D.review) { const [n, d] = [D.review.slice(0, -11), D.review.slice(-10)]; location.hash = 'plan'; setTimeout(() => { $('chat').scrollIntoView(); send(`Look back at my ride “${n}” on ${show(d, { day: 'numeric', month: 'long' })}. How did it go, and should anything change?`); }, 300); }
  else if (id === 'g-yes') run(async () => { await api('ai/agree', { body: { on: true, titles: $('g-titles').checked } }); await load(week); $('say').focus(); });
  else if (id === 'a-use') settings('ai', { body: { provider: 'included' } }).then(s => { if (s?.ai.ask) { location.hash = 'plan'; $('agree').open = true; setTimeout(() => $('agree').scrollIntoView(), 300); } });
  else if (id === 'a-stop') settings('ai/agree', { body: { on: false } }).then(s => s && toast('Stopped. Nothing more goes to the AI unless you agree again.'));
  else if (id === 'a-off') settings('ai', { body: { provider: document.querySelector('[name=ai]:checked').value, key: '' } });
  else if (id === 'u-ready') desktop.restart();
  else if (id === 'u-check') desktop.check().then(drawUpdates);
  else if (id === 'u-off') desktop.setKey('').then(drawUpdates);
  else if (id === 'wipe') $('wipebox').hidden = false;
  else if (id === 'wipeno') $('wipebox').hidden = true;
  else if (id === 'wipeyes') run(async () => { await api('wipe', { body: { sure: true } }); await window.desktop?.setKey(''); location.hash = ''; location.reload(); });
});
// A second press on the answer already given takes it back.
$('segs').addEventListener('click', e => { const t = e.target; if (t.matches('input') && V.check[t.name] === t.value) change({ op: 'checkin', [t.name]: null }); });
async function sync(id) {
  $('c-' + id).querySelector('.state').textContent = 'Syncing…';
  await run(() => api(`sources/${id}/sync`)); settings('settings', { method: 'GET' });
}
const restore = file => run(async () => {
  let d; try { d = JSON.parse(await file.text()); } catch { throw new Error('That isn’t a LegRoom data file. It is the one that Settings, Download my data makes.'); }
  const body = { plan: d?.plan, rides: d?.rides, nights: d?.nights, calendars: d?.calendars };
  const big = JSON.stringify(body).length > 12e6; if (big) delete body.calendars; // the server takes up to 16 MB
  const r = await api('restore', { body }); location.hash = 'plan'; await load();
  toast(`Your plan is back${r.added ? `, with ${many(r.added, 'ride')}` : ''}. ${big ? 'Your calendars were too big to bring back. ' : ''}Add your calendar links and keys again in Settings, because the file doesn’t hold them.`);
});
async function watch(path) { toast('Reading the rides in that folder…'); const s = await settings('folders', { body: { path } }); if (!s) return; $('d-path').value = '';
  const f = s.folders.find(f => f.path === path); toast(f?.rides ? `${many(f.rides, 'ride')} brought in. New ones follow by themselves.` : 'Folder added. New rides follow by themselves.');
  if (route() === 'rides') drawRides(await api('rides', { method: 'GET' })); }
document.addEventListener('change', async e => {
  const t = e.target, D = t.dataset;
  if (t.id === 'sleep' || t.name === 'hrv' || t.name === 'legs') { if (sel !== V.today) { sel = V.today; open = false; } change({ op: 'checkin', [t.name || t.id]: t.id === 'sleep' ? +t.value : t.value }); } // back to today, where the lines show what it did
  else if (D.f === 'start' || D.f === 'hours') { if (t.value) change({ op: 'update_goal', id: D.goal, ...(D.f === 'start' ? { start: t.value } : { minutes: +t.value * 60 }) }); }
  else if (t.id === 'restore' || t.id === 'restore-first') { const f = t.files[0]; t.value = ''; if (f) restore(f); }
  else if (D.goal) change({ op: 'update_goal', id: D.goal, [D.f]: D.f === 'flat' ? !!t.value : t.value }).then(() => { const g = V.goals.find(g => g.id === D.goal); if (g && D.f !== 'flat') t.value = g[D.f]; });
  else if (D.act === 'kind') change({ op: 'set_session', date: sel, kind: t.value });
  else if (D.act === 'start') pin(picked(), { start: t.value });
  else if (D.act === 'move' && t.value) swap(sel, t.value);
  else if (D.away) change({ op: 'mark_away', id: D.away, away: t.checked });
  else if (t.id === 'a-town') findTown(t.value.trim());
  else if (t.id === 'a-other') { if (t.value) useTown(places[+t.value]); }
  else if (t.id === 'a-in') change({ op: 'profile', trainer: t.value !== 'no', indoors: t.value === 'always' });
  else if (D.set) {
    if (t.type === 'time' && mins($('a-late').value) - mins($('a-early').value) < 60) { toast('Leave at least an hour between the first start and the last finish.'); around(); return; }
    if (t.type === 'time' && !t.value) return around();
    change({ op: 'profile', [D.set]: ['dark', 'cycleIn'].includes(D.set) ? !!t.value : D.set === 'travel' ? +t.value || null : t.value }).then(() => { if (D.set === 'travel') t.value = V.profile.travel ?? ''; });
  }
  else if (D.drain) change({ op: 'mark_event', id: D.drain, draining: t.checked });
  else if (D.felt && t.value) run(async () => drawRides(await api('rides/' + D.felt, { body: { effort: t.value } })));
  else if (D.share) settings(`sources/${D.share}/ai`, { body: { on: t.checked } }).then(s => { if (!s) t.checked = !t.checked; });
  else if (t.id === 'a-titles') settings('ai/titles', { body: { on: t.checked } }).then(s => { if (!s) t.checked = !t.checked; });
  else if (t.id === 'i-auto') settings('send', { body: { auto: t.checked } }).then(s => s || settings('settings', { method: 'GET' }));
  else if (t.id === 'f-kind') calKind();
  else if (t.name === 'ai') { $('a-key').value = ''; settings('ai', { body: { provider: t.value } }); }
  else if (t.id === 's-power') $('s-ftpbox').hidden = !t.checked;
  else if (t.name === 'aim') $('s-event').hidden = t.value !== 'event';
  else if (t.id === 'fit') {
    const files = [...t.files]; let ok = 0; const bad = []; t.value = '';
    for (const f of files) { toast(`Importing ${f.name}`); try { drawRides(await api('rides/file', { raw: f })); ok++; } catch (x) { bad.push(`${f.name}: ${x.message}`); } }
    toast(bad.length ? `${many(ok, 'ride')} imported. ${bad[0]}` : many(ok, 'ride') + ' imported.');
  }
  else if (t.id === 'f-file' && t.files[0]) { const f = t.files[0]; t.value = ''; if (await settings('feeds', { body: { name: $('f-name').value || f.name.replace(/\.ics$/i, ''), ics: await f.text() } })) { $('feed').reset(); calKind(); toast('Calendar added.'); } }
});
$('sleep').addEventListener('input', e => { $('sleepv').textContent = e.target.value + ' h'; });
$('say').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(e.target.value); } });
const swap = (a, b) => { if (a !== b) run(async () => { const v = await api('swap', { body: { week, a, b } }); sel = b; take(v); }); };

document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.id, val = id => $(id).value.trim(), nul = id => val(id) === '' ? null : +val(id);
  if (f === 'ask') send($('say').value);
  if (f === 'addev') { if (mins(val('evb')) <= mins(val('eva'))) return toast('The end time needs to be after the start time.'); change({ ...($('evr').checked ? { op: 'add_routine', days: [(day(sel).getDay() + 6) % 7] } : { op: 'add_event', date: sel }), title: val('evt'), start: val('eva'), end: val('evb'), draining: $('evh').checked, away: !!$('evw')?.checked }); }
  if (f === 'routine') {
    if (!ticked('w').length) return toast('Tick the days first.');
    if (mins(val('w-to')) <= mins(val('w-from'))) return toast('The end time needs to be after the start time.');
    await change({ op: 'add_routine', title: val('w-title') || 'Busy', days: ticked('w'), start: val('w-from'), end: val('w-to') }); e.target.reset(); $('a-more').open = false;
  }
  if (f === 'setup') {
    const aim = document.querySelector('[name=aim]:checked').value, ftp = $('s-power').checked ? nul('s-ftp') : null, busyDays = ticked('s'), hours = +val('s-hours');
    if (aim === 'event' && !val('s-edate')) return toast('Add the date of your event.');
    if (busyDays.length && !(mins(val('s-to')) > mins(val('s-from')))) return toast('The end time needs to be after the start time.');
    const town = val('s-town') && (await run(() => api('places?q=' + encodeURIComponent(val('s-town')), { method: 'GET' })))?.[0];
    await change({ op: 'profile', ftp, level: document.querySelector('[name=level]:checked').value, ...(town ? { lat: town.lat, lon: town.lon, place: town.name } : {}), maxHr: nul('s-hr'), power: $('s-power').checked, trainer: $('s-trainer').checked, weekdayMax: +val('s-weekday') },
      ...(busyDays.length ? [{ op: 'add_routine', title: 'Work or study', days: busyDays, start: val('s-from'), end: val('s-to') }] : []),
      ...(aim === 'ftp' ? [{ op: 'add_goal', type: 'ftp', ...(ftp ? { target: Math.round(ftp * 1.06) } : {}) }] : aim === 'event' ? [{ op: 'add_goal', type: 'event', name: val('s-ename') || 'My event', date: val('s-edate'), start: val('s-estart') || '09:00', minutes: (+val('s-elong') || 4) * 60 }] : aim === 'long' ? [{ op: 'add_goal', type: 'long', target: Math.max(1.5, Math.round(hours * .45 * 2) / 2) }] : []),
      { op: 'add_goal', type: 'hours', target: hours }, { op: 'add_goal', type: 'rest', target: +val('s-rest') }, ...(+val('s-gym') ? [{ op: 'add_goal', type: 'strength', target: +val('s-gym') }] : []), { op: 'finish_setup' });
    V.changed = undefined; render(); scrollTo(0, 0);
    toast(val('s-town') && !town ? 'Your week is ready, but that town wasn’t found. Try it again under your week.' : `Your week is ready. Add your calendar${TESTERS ? '' : ' and Garmin'} in Settings to make it yours.`);
  }
  if (f === 'ride') run(async () => { drawRides(await api('rides', { body: { name: val('r-name'), date: val('r-date'), time: val('r-time'), min: val('r-min'), km: val('r-km'), hr: val('r-hr'), effort: val('r-effort') } })); for (const k of ['name', 'min', 'km', 'hr']) $('r-' + k).value = ''; toast('Ride added.'); });
  if (f === 'feed') { if (!val('f-url')) return toast('Paste the calendar’s link, or use a file.'); if (await settings('feeds', { body: { name: val('f-name'), url: val('f-url') } })) { $('feed').reset(); calKind(); toast('Calendar added.'); } }
  const svc = e.target.dataset.connect;
  if (svc) {
    const oauth = !!$('i-' + svc), body = oauth ? { client: val('i-' + svc), secret: val('k-' + svc) } : { key: val('k-' + svc) };
    if (oauth) run(async () => { location.href = (await api('sources/' + svc, { body })).url; if (window.desktop) toast('Finish signing in in your browser, then come back here.'); });
    else if (await settings('sources/' + svc, { body })) { $('k-' + svc).value = ''; sync(svc); }
  }
  if (f === 'ukey') { const u = await desktop.setKey(val('u-key')); if (u.refused) toast(u.refused); else $('u-key').value = ''; drawUpdates(u); }
  if (f === 'folder') { if (!val('d-path')) return toast('Paste the folder’s path first.'); watch(val('d-path')); }
  if (f === 'aikey') { if (!val('a-key')) return toast('Paste your key first.'); if (await settings('ai', { body: { provider: document.querySelector('[name=ai]:checked').value, key: val('a-key') } })) { $('a-key').value = ''; toast('Key saved. Try a message on the Plan page.'); } }
  if (f === 'me') { await change({ op: 'profile', ftp: nul('m-ftp'), maxHr: nul('m-hr'), power: $('m-power').checked, level: val('m-level') || null }); await settings('settings', { method: 'GET' }); toast('Saved.'); }
});

let from = null;
const over = d => document.querySelectorAll('.day').forEach(x => x.classList.toggle('over', x === d));
$('week').addEventListener('dragstart', e => { const p = e.target.closest?.('.pick'); if (p) { from = p.dataset.pick; e.dataTransfer.setData('text/plain', from); e.dataTransfer.effectAllowed = 'move'; const bar = p.querySelector('[data-bar]'); if (bar) e.dataTransfer.setDragImage(bar, 12, 12); } });
$('week').addEventListener('dragover', e => { const d = e.target.closest('.day'), x = d && V.days.find(v => v.date === d.dataset.day); if (from && x && !x.past && !x.fixed) { e.preventDefault(); over(d); } else over(null); });
$('week').addEventListener('drop', e => { const d = e.target.closest('.day'); e.preventDefault(); if (from && d) swap(from, d.dataset.day); from = null; });
$('week').addEventListener('dragend', () => { from = null; over(null); });

// Pick up a new day, a fresh calendar or a finished sync when the window comes back.
document.addEventListener('visibilitychange', () => { if (!document.hidden && V?.setup && !busy && route() === 'plan' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) load(V.thisWeek ? undefined : week); });
// Rides and calendar changes that arrive while the page is open show up without a reload, but never while the rider is in the middle of something.
async function freshen() {
  if (document.hidden || !V?.setup || busy || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const p = await api('pulse', { method: 'GET' }).catch(() => null); if (!p || p.pulse === V.pulse) return;
  const v = route(), changed = V.changed;
  if (v === 'plan') { await load(V.thisWeek ? undefined : week); if (changed && !V.changed) { V.changed = changed; render(); } }
  else if (v === 'rides') { V.pulse = p.pulse; drawRides(await api('rides', { method: 'GET' })); }
}
setInterval(freshen, 6e4);
// ---- The installed app: its title bar and updates
function drawUpdates(u) {
  if (TESTERS) { $('u-state').textContent = `You have version ${u.version}.`; return; }
  $('u-ready').hidden = u.status !== 'ready'; $('u-ready').textContent = `Restart to update to ${u.next}`;
  $('u-state').innerHTML = `You have version ${esc(u.version)}. ` + ({ latest: 'It is the newest.', checking: 'Checking…', downloading: `Downloading ${esc(u.next)}, ${u.percent}%.`, ready: `Version ${esc(u.next)} is ready and goes in when you close the app.`, off: 'Automatic updates need a key first.', error: `<span class="clash">${esc(u.error)}</span>` }[u.status] ?? '');
  $('ukey').hidden = u.key ? u.status !== 'error' : u.status !== 'off' && u.status !== 'error'; $('u-off').hidden = !u.key; $('u-check').disabled = ['checking', 'downloading', 'ready'].includes(u.status);
}
if (window.desktop) {
  document.documentElement.classList.add('desktop'); $('app').hidden = false;
  desktop.onUpdates(drawUpdates); desktop.updates().then(drawUpdates);
  addEventListener('focus', () => { if (V?.setup && route() === 'settings' && !/INPUT|SELECT/.test(document.activeElement?.tagName)) settings('settings', { method: 'GET' }); }); // a sign-in may have finished in the browser
}

await load(); lookLink();
const back = new URLSearchParams(location.search), done = back.get('connected'), failed = back.get('failed'); // coming back from a sign-in
if (done || failed) history.replaceState(null, '', location.pathname + location.hash);
if (V && route() !== 'plan') dispatchEvent(new HashChangeEvent('hashchange'));
if (done || failed) setTimeout(() => { const c = document.getElementById('c-' + (done || failed)); if (c) { c.open = true; c.scrollIntoView({ block: 'center' }); } toast(done ? 'Connected. The first sync is running.' : 'That didn’t connect. The reason is in Settings.'); }, 600);
