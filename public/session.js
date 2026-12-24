// Taking a session with you: the ways to get it onto a device, and a guided version for riding without one.
import { at, clock, startOf, total } from './session-clock.js';

const WAYS = { power: 'Watts', hr: 'Heart rate', effort: 'How hard it feels' };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const dur = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '');
const kept = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* it just won't be remembered */ } return null; };
const aim = (s, way) => s.aim[way] ?? s.aim.effort;

// A saved ride counts as the rider's own and an AI may see it, so it says nothing about the plan, which a connected service may have shaped.
export const guidedRide = Object.freeze({ name: 'Guided ride' });

// What to say once sessions have gone somewhere.
const sentNote = (to, r) => { const n = `${r.count} session${r.count === 1 ? '' : 's'}`; return to === 'garmin' ? `${n} copied to your ${r.name}. Unplug it safely.` : to === 'zwift' ? `${n} put in Zwift, under Custom Workouts. Restart Zwift if it’s open.` : `${n} saved in ${r.folder}`; };

export function createSession({ api, toast, week, saved }) {
  const take = document.createElement('dialog'), guide = document.createElement('dialog');
  take.id = 'take'; guide.id = 'guide'; take.setAttribute('aria-labelledby', 'take-h'); guide.setAttribute('aria-labelledby', 'g-name');
  document.body.append(take, guide);
  const el = id => document.getElementById(id);
  let day, ways, way, devices = null, zwift = false;
  const pickWay = () => { const w = kept('way'); return ways.includes(w) ? w : ways[0]; };

  // ---- Which device?
  function open(d, w) { day = d; ways = w; way = pickWay(); devices = null; draw(); if (!take.open) take.showModal(); take.scrollTop = 0; look(); }
  async function look() {
    try { devices = (await api('device', { method: 'GET' })).devices; } catch { devices = []; }
    const box = el('t-garmin'); if (box) box.innerHTML = garmin();
    zwift = !!(await api('outbox', { method: 'GET' }).catch(() => null))?.zwift; const z = el('t-zwift'); if (z) z.innerHTML = toZwift();
  }
  const garmin = () => devices?.length
    ? `<p><b>${esc(devices[0])} is plugged in.</b></p><button class="go" data-t="copy">Put my sessions on it</button><p class="small">Copies every session left this week and next, and replaces the ones put there before. Unplug it safely, then look under Training, Workouts.</p><button data-t="rides">Bring in the rides on it</button><p class="small">These count as Garmin data, so an AI only sees them if you switch that on in Settings.</p>`
    : `<p>Plug it into this computer by USB. If it shows up as a drive, one press puts your sessions on it.</p><button data-t="look"${devices ? '' : ' disabled'}>${devices ? 'Look again' : 'Looking…'}</button>`;
  const toZwift = () => zwift ? `<button class="go" data-t="out" data-to="zwift">Put my sessions in Zwift</button><p class="small">Adds every session left this week and next to your custom workouts, and replaces the ones put there before. If Zwift is open, restart it.</p>`
    : `<p>Put the file in Zwift’s Workouts folder, inside the folder with your number, and restart Zwift. The Workouts folder is in AppData, Local, Zwift, or in Documents, Zwift on older versions.</p>`;
  const atFtp = () => `It uses the FTP you set there${day.ftp ? `, so check that it says ${day.ftp} W` : ''}.`;
  const unnumbered = day => day.steps.some(s => way === 'effort' || way === 'hr' && !s.hr);
  function draw() {
    const fit = `<a class="btn" href="/api/workout/${day.date}?type=fit&by=${way}">Download .fit file</a>`, missing = [!ways.includes('power') && 'Tick “I have a power meter” to use watts.', !ways.includes('hr') && 'Add your highest heart rate to use heart rate.'].filter(Boolean);
    const was = [...take.querySelectorAll('details[open]')].map(x => x.id), focus = document.activeElement?.id;
    take.innerHTML = `<div class="stack"><div class="row gap"><h2 id="take-h">Take this session with you</h2><button data-t="close">Close</button></div><p id="t-note" role="status"></p>
<p><b>${esc(day.label)}</b>, ${esc(day.day)}</p>
<fieldset><legend>Follow it by</legend><div class="seg">${Object.entries(WAYS).map(([k, n]) => `<label><input type="radio" name="way" id="way-${k}" value="${k}"${k === way ? ' checked' : ''}${ways.includes(k) ? '' : ' disabled'}><span>${n}</span></label>`).join('')}</div></fieldset>
${missing.length ? `<p class="small">${missing.join(' ')} ${missing.length > 1 ? 'Both are' : 'It’s'} in <a href="#settings" data-t="close">Settings</a>, under About you.</p>` : ''}
<div class="wide">
<details id="t-here" name="where"><summary>No bike computer: this screen</summary><div class="stack"><p>Counts down each part, says what comes next and beeps at the changes. It works with any bike, gym bikes included, and you can save the ride at the end.</p><button class="go" data-t="start">Start now</button></div></details>
<details id="t-phone" name="where"><summary>Your phone, or paper</summary><div class="stack"><p>Copy the steps and paste them into a message or note to yourself. The week’s calendar download has the steps inside each ride too, so they show up on your phone.</p><div class="row"><button data-t="text">Copy the steps</button><a class="btn" href="/api/calendar?week=${week()}&by=${way}">Download week for your calendar</a></div></div></details>
<details id="t-g" name="where"><summary>Garmin bike computer or watch</summary><div class="stack"><div id="t-garmin" class="stack">${garmin()}</div><p>Newer watches and some newer bike computers don’t show up as a drive. For those, download the file, open the device in File Explorer and copy the file into its GARMIN folder, then NewFiles.</p>${fit}<p class="small">Garmin’s phone app can’t open these files.</p></div></details>
<details id="t-karoo" name="where"><summary>Hammerhead Karoo</summary><div class="stack"><p>Download the file, then go to <a href="https://dashboard.hammerhead.io" target="_blank" rel="noreferrer">dashboard.hammerhead.io</a>, choose Workouts, then Add Workout. It reaches the Karoo the next time that is online.</p>${unnumbered(day) ? '<p>A Karoo needs a number for every step, so it may refuse this one. Follow it by watts if you can.</p>' : ''}${fit}</div></details>
<details id="t-wahoo" name="where"><summary>Wahoo bike computer</summary><div class="stack">${ways.includes('power') ? `<p>Save your sessions as files, then copy them across by USB.</p>
<div class="row"><button class="go" data-t="out" data-to="wahoo">Files for an ACE, BOLT 3 or ROAM 3</button><button data-t="out" data-to="wahoo-older">Files for an older ELEMNT, BOLT or ROAM</button></div>
<ol class="how"><li>On an ACE, BOLT 3 or ROAM 3, first allow USB access: in the Wahoo app, open Devices, your device, Settings.</li><li>Switch the Wahoo on and plug it in. It shows up in File Explorer like a phone.</li><li>Copy the files from the folder that opened into the one called plans on the Wahoo.</li><li>Unplug it, open Planned Workouts on it and press Sync.</li></ol>
<p class="small">The files hold every session left this week and next. ${atFtp()} Wahoo’s own help covers the newer three. The older ones aren’t supported by Wahoo, and riders report that it works on some versions and not on others.</p>` : '<p>A Wahoo leaves out steps without a watts target, so this needs a power meter. If you have one, tick it in <a href="#settings" data-t="close">Settings</a>, under About you. Otherwise use this screen or your phone for the steps.</p>'}</div></details>
<details id="t-whoosh" name="where"><summary>MyWhoosh</summary><div class="stack"><p>MyWhoosh only takes workouts through its website, one at a time.</p><button class="go" data-t="out" data-to="mywhoosh">Save my sessions for MyWhoosh</button>
<ol class="how"><li>Open <a href="https://workout.mywhoosh.com" target="_blank" rel="noreferrer">workout.mywhoosh.com</a> and sign in with your MyWhoosh account.</li><li>Choose Create New, then Import Workout, and pick a file from the folder that opened.</li><li>Press Export to MyWhoosh.</li><li>Close and reopen MyWhoosh. The session is under Workouts.</li></ol>
<p class="small">${atFtp()} Each saved workout takes one of your places there, so delete old ones when they run out. Your finished rides can come in by themselves: look on the <a href="#rides" data-t="close">Rides page</a>.</p><a class="btn" href="/api/workout/${day.date}?for=mywhoosh">Only this session</a></div></details>
<details id="t-indoor" name="where"><summary>Zwift, ROUVY and other indoor apps</summary><div class="stack"><div id="t-zwift" class="stack">${toZwift()}</div><p>ROUVY and others take the .zwo file on their websites. ${atFtp()}</p><a class="btn" href="/api/workout/${day.date}">Download .zwo file</a></div></details>
<details id="t-other" name="where"><summary>COROS, Suunto, Polar and Apple Watch</summary><div class="stack"><p>We found no dependable way to load a workout file onto these from a computer. Use this screen or your phone for the steps, and record the ride on your device as usual.</p><p class="small">If you already use intervals.icu, it can pass sessions to some of them, and to Garmin and Wahoo. Connect it in <a href="#settings" data-t="close">Settings</a>.</p></div></details>
</div>
<h3>The session</h3>
<ol class="steps">${day.steps.map(s => `<li class="${s.part}"><b>${s.name}</b><span>${dur(s.min)}</span><span>${esc(aim(s, way))}</span></li>`).join('')}</ol>
${way === 'hr' && day.steps.some(s => !s.hr) ? '<p class="small">Those hard efforts are too short for heart rate to catch up, so go by feel.</p>' : ''}</div>`;
    for (const id of was) el(id).open = true;
    if (focus?.startsWith('way-')) el(focus)?.focus();
  }
  take.addEventListener('change', e => { if (e.target.name === 'way') { way = e.target.value; kept('way', way); draw(); } });
  take.addEventListener('click', async e => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    const t = b.dataset.t;
    const note = m => { el('t-note').textContent = m; el('t-note').scrollIntoView({ block: 'nearest' }); };
    if (t === 'close') take.close();
    if (t === 'start') { take.close(); start(day, ways); }
    if (t === 'look') { b.disabled = true; b.textContent = 'Looking…'; await look(); if (!devices.length) note('No Garmin drive found. Give it a minute after plugging it in.'); }
    if (t === 'copy') { b.disabled = true; try { const r = await api('device', { body: { by: way } }); note(sentNote('garmin', r)); saved(); } catch (x) { note(x.message); } look(); }
    if (t === 'rides') { b.disabled = true; try { const r = await api('device/rides'); note(r.count ? `${r.count} ride${r.count === 1 ? '' : 's'} brought in from your ${r.name}.` : `There are no new rides on your ${r.name}.`); if (r.count) saved(); } catch (x) { note(x.message); } b.disabled = false; }
    if (t === 'out') { b.disabled = true; try { note(sentNote(b.dataset.to, await api('outbox', { body: { to: b.dataset.to } }))); saved(); } catch (x) { note(x.message); } b.disabled = false; }
    if (t === 'text') try { await navigator.clipboard.writeText([`${day.name}, ${dur(day.min)}`, ...day.steps.map(s => `${s.name}: ${dur(s.min)}, ${aim(s, way)}`)].join('\n')); note('Copied.'); } catch { note('Copying didn’t work here. Use the calendar download instead.'); }
  });

  // ---- The guided session
  let run = null, tick, lock, sound;
  const now = () => performance.now() / 1000, gone = () => run.before + (run.since == null ? 0 : now() - run.since);
  function start(d, w) {
    day = d; ways = w; way = pickWay();
    const t = new Date(), p = n => String(n).padStart(2, '0');
    run = { before: 0, since: null, step: -1, beat: null, rode: 0, date: `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`, time: `${p(t.getHours())}:${p(t.getMinutes())}` };
    const top = Math.max(...day.steps.map(s => s.power[1]));
    guide.innerHTML = `<div class="g-top row gap"><p id="g-of"></p><div class="row"><label class="tick"><input type="checkbox" id="g-beep"${kept('beep') === 'off' ? '' : ' checked'}>Beeps</label><label class="tick" id="g-voice"><input type="checkbox" id="g-say"${kept('say') === 'on' ? ' checked' : ''}>Voice</label><button data-g="end">End</button></div></div>
<div class="g-main"><h2 id="g-name" aria-live="polite"></h2><p id="g-left" role="timer"></p><p id="g-aim"></p><p id="g-more"></p><p id="g-next"></p></div>
<div><div id="g-bars" aria-hidden="true">${day.steps.map(s => `<i class="${s.part === 'work' ? 'h' : ''}" style="flex:${s.min};height:${s.power[1] / top * 100}%"></i>`).join('')}<b id="g-at"></b></div><p id="g-total" class="small"></p></div>
<div class="row g-keys"><button data-g="back">Back a part</button><button class="go" data-g="go" id="g-go">Pause</button><button data-g="skip">Skip this part</button></div>`;
    el('g-voice').hidden = !voice();
    if (!guide.open) guide.showModal();
    go(); el('g-go').focus();
    clearInterval(tick); tick = setInterval(paint, 200); paint();
  }
  // Only voices on this computer. Some browsers also list ones that send the words away to be spoken.
  const voice = () => { const all = window.speechSynthesis?.getVoices().filter(v => v.localService && /^en/i.test(v.lang)) ?? []; return all.find(v => /GB/i.test(v.lang)) ?? all[0]; };
  window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (run && el('g-voice')) el('g-voice').hidden = !voice(); });
  function say(words) { const v = voice(); if (!v || !el('g-say')?.checked) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(words); u.voice = v; u.lang = v.lang; speechSynthesis.speak(u); }
  function beep(hz, long) {
    if (!el('g-beep')?.checked) return;
    try {
      sound ??= new AudioContext(); if (sound.state === 'suspended') sound.resume();
      const o = sound.createOscillator(), g = sound.createGain(), t = sound.currentTime, end = t + (long ? .5 : .14);
      o.frequency.value = hz; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, end); o.connect(g).connect(sound.destination); o.start(t); o.stop(end);
    } catch { /* no sound here */ }
  }
  const awake = async () => { try { lock = await navigator.wakeLock?.request('screen'); if (!run || run.since == null) sleepy(); } catch { /* the screen may dim */ } };
  const sleepy = () => { lock?.release().catch(() => {}); lock = null; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && run?.since != null) awake(); });
  function go() { run.since = now(); awake(); }
  function pause() { run.before = gone(); run.rode += now() - run.since; run.since = null; sleepy(); }
  const jump = i => { const on = run.since != null; if (on) pause(); run.before = startOf(day.steps, i); run.step = -1; if (on) go(); paint(); };
  function paint() {
    if (!run || !el('g-left')) return;
    const list = day.steps, sec = gone(), a = at(list, sec), s = list[a.i], next = list[a.i + 1], on = run.since != null;
    if (a.done) return finish();
    el('g-left').textContent = clock(a.left); el('g-at').style.left = Math.min(100, sec / total(list) * 100) + '%';
    el('g-total').textContent = `${clock(total(list) - sec)} left of ${dur(day.min)}`; el('g-go').textContent = on ? 'Pause' : 'Carry on';
    if (run.step !== a.i) {
      const first = run.step < 0; run.step = a.i; run.beat = null;
      guide.className = s.part; el('g-name').textContent = s.name; el('g-aim').textContent = aim(s, way);
      el('g-more').textContent = s.aim[way] && way !== 'effort' ? s.aim.effort : ''; el('g-of').textContent = `${day.name}, part ${a.i + 1} of ${list.length}`;
      el('g-next').textContent = next ? `Next: ${next.name.toLowerCase()}, ${dur(next.min)}` : 'Last part';
      if (on) { if (!first) beep(880, true); say(`${s.name}. ${dur(s.min).replace('min', 'minutes').replace(' h', ' hours')}. ${aim(s, way).replace(' W', ' watts').replace('bpm', 'beats a minute')}`); }
    }
    const n = Math.ceil(a.left);
    if (on && n <= 3 && n !== run.beat) { run.beat = n; beep(600); }
  }
  function finish() {
    if (run.since != null) pause();
    clearInterval(tick);
    const left = !at(day.steps, run.before).done, min = Math.round(run.rode / 60);
    if (!left) beep(880, true);
    guide.className = 'end';
    guide.innerHTML = `<div class="g-main stack"><h2 id="g-name" tabindex="-1">${left ? 'End here?' : 'Session done'}</h2><p>${min ? `You rode for ${dur(min)}.` : 'Less than a minute so far.'}</p>
${min ? `<form id="g-save" class="stack"><fieldset><legend>How did it feel?</legend><div class="seg">${[['easy', 'Easy'], ['steady', 'Steady'], ['hard', 'Hard']].map(([v, n]) => `<label><input type="radio" name="felt" value="${v}" required><span>${n}</span></label>`).join('')}</div></fieldset><p class="small">Save it if nothing else recorded this ride. Then it counts towards your week and training load.</p><button class="go">Save this ride</button></form>` : ''}
<div class="row">${left ? '<button data-g="resume">Carry on riding</button>' : ''}<button data-g="leave">${min ? 'Close without saving' : 'Close'}</button></div></div>`;
    el('g-name').focus();
  }
  function leave() { run = null; clearInterval(tick); sleepy(); window.speechSynthesis?.cancel(); guide.close(); }
  function resume() { const was = run; start(day, ways); Object.assign(run, { ...was, step: -1, since: run.since }); paint(); }
  guide.addEventListener('cancel', e => { e.preventDefault(); if (run && el('g-left')) finish(); else leave(); });
  guide.addEventListener('close', () => { if (run) { if (run.since != null) pause(); clearInterval(tick); run = null; } });
  guide.addEventListener('change', e => { if (e.target.id === 'g-beep') kept('beep', e.target.checked ? 'on' : 'off'); if (e.target.id === 'g-say') { kept('say', e.target.checked ? 'on' : 'off'); if (!e.target.checked) speechSynthesis.cancel(); } });
  guide.addEventListener('click', e => {
    const g = e.target.closest('[data-g]')?.dataset.g; if (!g) return;
    if (g === 'go') { run.since == null ? go() : pause(); paint(); }
    if (g === 'skip') run.step + 1 < day.steps.length ? jump(run.step + 1) : finish();
    if (g === 'back') jump(at(day.steps, gone()).through > 5 ? run.step : Math.max(0, run.step - 1));
    if (g === 'end') finish();
    if (g === 'resume') resume();
    if (g === 'leave') leave();
  });
  guide.addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const b = e.target.querySelector('button'); b.disabled = true;
    try { await api('rides', { body: { ...guidedRide, date: run.date, time: run.time, min: Math.max(1, Math.round(run.rode / 60)), effort: e.target.felt.value } }); leave(); toast('Ride saved.'); saved(); } catch (x) { b.disabled = false; toast(x.message); }
  });
  return { open, start, sentNote };
}
