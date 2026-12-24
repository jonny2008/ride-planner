// Talks to the services that share the "chat completions" format. Claude goes through its own SDK in coach.js.
import { UserError } from './errors.js';
import { includedUrl } from './providers.js';

const base = p => (process.env[`RIDE_PLANNER_${p.id.toUpperCase()}_URL`] ?? p.base).replace(/\/$/, '');
const badKey = (status, text) => status === 401 || status === 403 || status === 400 && /api.?key/i.test(text);

async function call(p, key, path, { body, signal, wait = 120e3 }) {
  const limit = AbortSignal.timeout(wait);
  let res, text;
  try {
    res = await fetch(base(p) + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: signal ? AbortSignal.any([signal, limit]) : limit });
    text = await res.text();
  } catch {
    if (signal?.aborted) throw new UserError('Stopped.', 499);
    throw new UserError(limit.aborted ? `${p.who} took too long to answer. Try again.` : `${p.who} couldn’t be reached. Check your connection.`, 502);
  }
  return { ok: res.ok, status: res.status, text };
}

function explain(p, { status, text }) {
  if (badKey(status, text)) return new UserError(`${p.who} didn’t accept the key. Check it in Settings.`, 401, 'ai_key');
  if (status === 402 || /insufficient_quota|credit balance/i.test(text)) return new UserError(`Your ${p.who} account is out of credit.`, 402);
  if (status === 413) return new UserError(`That is too much for ${p.who} in one go. Clear the chat and try again.`, 413);
  if (status === 429) return new UserError(`You’ve reached ${p.who}’s limit for now. Wait a minute and try again. If it keeps happening, today’s allowance may be used up.`, 429);
  console.error(`${p.who} error`, status, text.slice(0, 500));
  if (status === 404) return new UserError(`${p.who} no longer offers the model this app uses, or your account can’t use it. Pick another AI in Settings.`, 502);
  return new UserError(`${p.who} returned an error (${status}). Try again.`, 502);
}

// Only a refused key is a reason not to save it. Anything else may pass.
export async function checkKey(p, key) {
  const r = await call(p, key, p.check ?? '/models', { wait: 15e3 }).catch(() => null);
  if (r && badKey(r.status, r.text)) throw explain(p, r);
}

export async function complete(p, { key, system, messages, schema, signal }) {
  const ask = strict => call(p, key, '/chat/completions', { signal, body: {
    model: p.model, ...p.extra, ...(strict ? {} : { provider: undefined }),
    messages: [{ role: 'system', content: strict ? system : `${system}\n\nAnswer with one JSON object and nothing else. It must match this schema:\n${JSON.stringify(schema)}` }, ...messages],
    response_format: strict ? { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } : { type: 'json_object' },
  } });
  let r = await ask(true);
  // Some models turn down a strict schema or fail to follow it. Plain JSON is the second try, and the answer is checked either way.
  if ((r.status === 400 || r.status === 422) && !badKey(r.status, r.text)) r = await ask(false);
  if (!r.ok) throw explain(p, r);
  let data; try { data = JSON.parse(r.text); } catch { /* handled below */ }
  // Some services report a failure inside a 200 answer.
  if (data?.error) throw explain(p, { status: Number(data.error.code) || 502, text: JSON.stringify(data.error) });
  const c = data?.choices?.[0], out = c?.message?.content;
  if (c?.message?.refusal || c?.finish_reason === 'content_filter') throw new UserError(`${p.who} declined to answer that one. Try asking in a different way.`, 422);
  if (c?.finish_reason === 'length') throw new UserError('That answer was cut short. Try again.', 502);
  return typeof out === 'string' ? out : Array.isArray(out) ? out.map(x => x?.text ?? '').join('') : '';
}

// The chat that needs no key. `install` is a random number for this copy of the app, used only to count today's messages.
const LIMITS = {
  rider: 'You’ve used today’s free messages. You get more tomorrow, or you can add your own AI key in Settings.',
  everyone: 'The free AI has reached its limit for today. Try again tomorrow, or add your own AI key in Settings.',
  fast: 'That was a lot of messages at once. Wait a minute and try again.',
  long: 'That is too much for the free AI in one go. Clear the chat and try again.',
};
export async function completeIncluded(p, { install, messages, signal }) {
  const limit = AbortSignal.timeout(90e3); let res, data;
  try {
    res = await fetch(includedUrl() + '/v1/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LegRoom-Install': install }, body: JSON.stringify({ messages }), signal: signal ? AbortSignal.any([signal, limit]) : limit });
    data = await res.json().catch(() => null);
  } catch {
    if (signal?.aborted) throw new UserError('Stopped.', 499);
    throw new UserError(limit.aborted ? 'The AI took too long to answer. Try again.' : 'The AI couldn’t be reached. Check your connection.', 502);
  }
  if (res.ok && typeof data?.text === 'string') return data.text;
  if (Object.hasOwn(LIMITS, data?.code ?? '')) throw new UserError(LIMITS[data.code], data.code === 'long' ? 413 : 429);
  console.error('Included AI error', res.status, data?.code);
  throw new UserError(data?.code === 'old' ? 'This version of the app is too old for the free AI. Update it and try again.' : 'The AI couldn’t answer that. Try again.', 502);
}
