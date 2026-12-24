// Answers one chat message for a rider without a key of their own. It keeps nothing: no messages, no answers, no addresses.
// The only thing written down is how many messages each copy of the app has sent today (allowance.js).
import { FORMAT, SYSTEM, datesAgree } from '../server/prompt.js';

export const MODEL = '@cf/openai/gpt-oss-120b';
const MOST = 60_000; // characters in one request
const say = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const hash = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');

// Only the shape the app sends: a conversation that starts and ends with the rider and carries their plan.
function read(text) {
  let m; try { m = JSON.parse(text).messages; } catch { return null; }
  if (!Array.isArray(m) || !m.length || m.length > 21) return null;
  if (!m.every((x, i) => (x?.role === 'user' || i > 0 && x?.role === 'assistant') && typeof x.content === 'string' && x.content)) return null;
  if (m.at(-1).role !== 'user' || !m.at(-1).content.startsWith('<current_data>')) return null;
  return m.map(({ role, content }) => ({ role, content }));
}

// `env` has AI (Cloudflare's models), BURST (a short-term limit) and counter() (today's count). `now` is for tests.
export async function chat(request, env, now = new Date()) {
  if (new URL(request.url).pathname !== '/v1/chat') return say(404, { code: 'missing' });
  if (request.method !== 'POST') return say(405, { code: 'method' });
  const install = request.headers.get('x-legroom-install') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(install)) return say(400, { code: 'old' });
  // The address is only held in memory by Cloudflare's limiter, for a minute.
  if (!(await env.BURST.limit({ key: request.headers.get('cf-connecting-ip') ?? 'none' })).success) return say(429, { code: 'fast' });
  if (Number(request.headers.get('content-length')) > MOST * 4) return say(413, { code: 'long' });
  const text = await request.text();
  if (text.length > MOST) return say(413, { code: 'long' });
  const messages = read(text);
  if (!messages) return say(400, { code: 'old' });

  // Hashed with the date, so one day's count can't be tied to the next day's.
  const day = now.toISOString().slice(0, 10), who = await hash(`${day} ${install}`), counter = env.counter();
  const full = await counter.take(day, who, Number(env.PER_RIDER), Number(env.EVERYONE));
  if (full) return say(429, { code: full });
  try {
    for (let go = 0; go < 2; go++) { // a second try when the answer isn't usable or a date doesn't match its day
      const r = await env.AI.run(MODEL, { messages: [{ role: 'system', content: SYSTEM + FORMAT }, ...messages], max_tokens: 4000, reasoning_effort: 'medium' });
      const c = r?.choices?.[0], out = c?.message?.content;
      if (c?.finish_reason === 'stop' && typeof out === 'string' && datesAgree(out)) return say(200, { text: out });
    }
  } catch (e) {
    // The day's free allowance is Cloudflare's to give. Its message never holds what the rider wrote, but only the kind of fault is logged.
    if (/neurons|allocation|4006/i.test(e?.message ?? '')) { await counter.giveBack(day, who); return say(429, { code: 'everyone' }); }
    console.error('AI call failed', e?.name);
  }
  await counter.giveBack(day, who);
  return say(502, { code: 'answer' });
}
