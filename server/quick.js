// The chat when no AI is set up. It knows a handful of common requests by their words, answers on this computer and sends
// nothing anywhere. It only uses what the rider typed, says plainly when it doesn't understand, and suggests changes the
// same way the AI does: nothing moves until the rider presses Apply.
import { DAYS, addDays, dur, hm, mondayOf } from '../shared/engine.js';

const DAY = new RegExp(`\\b(?:(next|this)\\s+)?(${DAYS.map(d => `${d}s?|${d.slice(0, 3)}`).join('|')}|tues|weds|thurs?)\\b`, 'i');
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const CLOCK = '(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm)?', SPAN = new RegExp(`\\b${CLOCK}\\s*(?:-|–|to|till|until)\\s*${CLOCK}\\b`, 'i');
export const HELP = 'I can’t have a real conversation without an AI, but I can do these: note how you slept and how your legs feel, block out time (“exam on Friday 9 to 12”), make a day easy, a rest day or the long ride, change your weekly hours (“6 hours this week”), or explain why today looks the way it does.';

const nameOf = date => { const [y, m, d] = date.split('-'); return DAYS[(new Date(+y, m - 1, +d).getDay() + 6) % 7]; };
export function dayIn(text, today) {
  if (/\b(today|tonight|this (morning|afternoon|evening))\b/i.test(text)) return today;
  if (/\btomorrow\b/i.test(text)) return addDays(today, 1);
  const m = text.match(DAY); if (!m) return null;
  const i = DAYS.findIndex(d => d.slice(0, 3).toLowerCase() === m[2].slice(0, 3).toLowerCase()), monday = mondayOf(today);
  if (m[1]?.toLowerCase() === 'next') return addDays(monday, 7 + i); // the one in next week
  const d = addDays(monday, i); return d >= today ? d : addDays(d, 7);
}
// "9 to 12", "5-10pm", "17:00 to 22:30". Without am or pm, an end before the start means the afternoon.
export function spanIn(text) {
  const m = text.match(SPAN); if (!m) return null;
  const [, h1, m1, p1, h2, m2, p2] = m, at = (h, mm, p) => ((+h % 12) + (p?.toLowerCase() === 'pm' ? 12 : 0)) * 60 + +(mm ?? 0), plain = (h, mm) => +h * 60 + +(mm ?? 0);
  if ([h1, h2].some(h => +h > 24) || [m1, m2].some(x => +(x ?? 0) > 59)) return null;
  let b = p2 ? at(h2, m2, p2) : plain(h2, m2), a = p1 ? at(h1, m1, p1) : plain(h1, m1);
  if (!p1 && p2?.toLowerCase() === 'pm' && +h1 < 12 && a + 720 < b) a += 720; // "5 to 10pm"
  if (b <= a && !p2 && +h2 <= 12) b += 720;
  return b > a && b <= 1440 ? [a, Math.min(b, 1439)] : null;
}

const EVENT = /\b(exams?|tests?|interviews?|deadlines?|lectures?|class(?:es)?|labs?|work(?:ing)?|shifts?|meetings?|appointments?|dinner|party|travel(?:ling)?|flight|busy|dentist|doctor)\b/i, DRAINS = /^(exam|interview|shift|travel|flight)/i;
const hours = v => NUMBERS[v.toLowerCase()] ?? +v.replace(',', '.');

const SAFE = ['Goal', 'Season', 'Your choice', 'Clash', 'Calendar', 'Commitments', 'Travel', 'Weather', 'Daylight', 'Indoors', 'Strength', 'Length', 'Why easy']; // reasons that don't repeat what a service's rides or sleep show
// `week` and `next` are the weeks as the rider sees them. Returns what to say and what to suggest.
export function quick(text, { today, week }) {
  const changes = [], said = [], ask = [], checkin = {};
  const now = week.days.find(d => d.today);
  if (/\b(ill|sick|fever|flu|injur(?:y|ed)|dizz(?:y|iness)|chest pains?)\b/i.test(text)) return { reply: 'Leave training for today. I’ve suggested a rest day, and you can change more days once you know how you feel.' + (/chest pain|dizz/i.test(text) ? ' Speak to a health professional about this.' : ''), changes: [{ op: 'set_session', date: today, kind: 'rest' }] };
  const plain = text.replace(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+and a half\b/gi, (_, n) => `${hours(n)}.5`);
  const clauses = plain.split(/[;,!?\n]|\.(?!\d)|\b(?:and|but|so|then)\b/i).map(c => c.trim()).filter(Boolean);
  let last = null; // "exam on Friday, 9 to 12": the time can come in the next part
  for (const c of clauses) {
    const day = dayIn(c, today), span = spanIn(c); let m;
    if (span && last && !day && !EVENT.test(c)) { last.span = span; continue; }
    if ((m = c.match(/\bsle(?:pt|ep)\b.*?\b(\d{1,2}(?:[.,]\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:h\b|hrs?\b|hours?\b)/i)) && !span) { const n = hours(m[1]); if (n <= 14) { checkin.sleep = n; continue; } }
    if (/\bsle(pt|ep)\b/i.test(c) && /\b(bad(ly)?|poor(ly)?|awful(ly)?|terribl[ey]|didn.?t|hardly|barely)\b/i.test(c)) ask.push('How many hours did you sleep? Say “I slept 5 hours”, or move the sleep slider.');
    if (/\blegs?\b/i.test(c)) { const l = /\b(heavy|tired|sore|dead|ach(?:e|y|ing))\b/i.test(c) ? 'heavy' : /\b(fresh|good|great)\b/i.test(c) ? 'fresh' : /\b(ok|okay|normal|fine)\b/i.test(c) ? 'ok' : null; if (l && !/\bnot\b|n.t\b/i.test(c)) { checkin.legs = l; continue; } }
    if ((m = c.match(EVENT)) && !/\bafter\b|\bbefore\b|\boff (work|class|lectures)\b/i.test(c)) { if (day || span) { last = { day: day ?? today, title: m[1], span }; ask.push(last); } else if (/\b(have|got|there.?s|busy)\b/i.test(c)) ask.push(`Which day, and from when to when? For example, “${m[1].toLowerCase()} on Friday 9 to 12”.`); continue; }
    if (day && /\b(can.?t|cannot|no) (ride|riding|train|training|cycle|cycling)\b|\b(rest(?! of)|day off (the bike|riding|training)|skip)\b/i.test(c)) { changes.push({ op: 'set_session', date: day, kind: 'rest' }); said.push(`${nameOf(day)} as a rest day`); continue; }
    if (day && /\b(eas(?:y|ier)|light(?:er)?|gentle|recovery)\b/i.test(c)) { changes.push({ op: 'set_session', date: day, kind: 'recovery' }); said.push(`an easy spin on ${nameOf(day)}`); continue; }
    if ((m = c.match(/\b(\d{1,2}(?:[.,]\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:h\b|hrs?\b|hours?\b).*\bweek/i)) && !/\bsle/i.test(c)) { const n = hours(m[1]); changes.push({ op: 'add_goal', type: 'hours', target: n }); said.push(`${n} hours a week as your goal, until you change it`); continue; }
    if (day && /\blong (ride|one|session)\b/i.test(c) && !/n.t\b|\bnot?\b/i.test(c)) { changes.push({ op: 'set_session', date: day, kind: 'long' }); said.push(`the long ride on ${nameOf(day)}`); continue; }
    if (/\b(less|not much|little) time\b/i.test(c)) ask.push('How many hours can you ride? Say “4 hours this week”.');
  }
  for (const [i, a] of ask.entries()) if (typeof a === 'object') {
    if (!a.span) { ask[i] = `When on ${nameOf(a.day)} is it? Say “${a.title.toLowerCase()} on ${nameOf(a.day)} 9 to 12”.`; continue; }
    const title = a.title[0].toUpperCase() + a.title.slice(1).toLowerCase();
    changes.push({ op: 'add_event', date: a.day, title, start: hm(a.span[0]), end: hm(a.span[1]), draining: DRAINS.test(title) }); said.push(`${nameOf(a.day)} ${hm(a.span[0])} to ${hm(a.span[1])} as taken`); ask[i] = null;
  }
  if (checkin.sleep != null || checkin.legs) { changes.unshift({ op: 'checkin', ...checkin }); said.unshift('this morning’s check-in'); }
  const list = said.length > 1 ? said.slice(0, -1).join(', ') + ' and ' + said.at(-1) : said[0], questions = [...new Set(ask.filter(Boolean))];
  if (changes.length) return { reply: [`Here is what I’d change: ${list}. The rest of the week is planned again around it.`, ...questions].join('\n\n'), changes };
  if (questions.length) return { reply: questions.join('\n\n'), changes };
  // Recovery numbers can come from a connected service, so they aren't copied into the chat, where disconnecting wouldn't delete them.
  if (/\bwhy\b|\bexplain\b/i.test(text) && now) return { reply: `Today: ${now.past ? 'you’ve already ridden' : now.name + (now.min ? ', ' + dur(now.min) : '')}.\n\n${now.reasons.filter(([a]) => SAFE.includes(a)).map(([a, b]) => `${a}: ${b.replace(/ Your longest in the last 30 days was .*| towards [\d.]+ hours|It comes the day after a hard ride, so your legs get a break\. /, '')}`).join('\n')}\n\nRecovery counts too. It is with today’s reasons on the Plan page, and you can press any other day to see its own.`, changes };
  return { reply: HELP, changes };
}
