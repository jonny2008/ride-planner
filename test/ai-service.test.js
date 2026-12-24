// The included AI's service and the app's side of it, with a made-up AI in place of Cloudflare's.
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { allowance } from '../ai-service/allowance.js';
import { MODEL, chat } from '../ai-service/chat.js';
import { ask } from '../server/coach.js';
import { datesAgree } from '../server/prompt.js';
import { INCLUDED } from '../server/providers.js';

process.env.LEGROOM_AI_URL = ''; // the real service is never used in tests

const GOOD = '{"reply":"Rest.","changes":[{"op":"set_session","weekday":"Thursday","date":"2027-01-21","kind":"rest"}]}', WRONG = GOOD.replace('2027-01-21', '2027-01-20');
const done = (content, finish_reason = 'stop') => ({ choices: [{ finish_reason, message: { content } }] });
const A = '11111111-1111-4111-8111-111111111111', B = A.replaceAll('1', '2'), data = '<current_data>\n{}\n</current_data>\n\nhi';
function service({ perRider = '2', everyone = '3' } = {}) {
  const db = new DatabaseSync(':memory:'), counts = allowance((text, ...v) => { const q = db.prepare(text); return /^SELECT/.test(text) ? q.all(...v) : (q.run(...v), []); });
  const s = { asked: [], answers: [], burst: true, db, counts, now: new Date('2027-01-19T10:00:00Z') };
  const env = { PER_RIDER: perRider, EVERYONE: everyone, counter: () => counts, BURST: { limit: async () => ({ success: s.burst }) }, AI: { run: async (model, input) => { s.asked.push({ model, ...input }); const a = s.answers.shift() ?? done(GOOD); if (a instanceof Error) throw a; return a; } } };
  s.fetch = request => chat(request, env, s.now);
  s.send = async (who = A, messages = [{ role: 'user', content: data }], more = {}) => { const r = await s.fetch(new Request('https://ai.test/v1/chat', { method: 'POST', headers: { 'x-legroom-install': who }, body: JSON.stringify({ messages }), ...more })); return [r.status, await r.json()]; };
  return s;
}

test('a message gets an answer, and only the count is kept', async () => {
  const s = service();
  assert.deepEqual(await s.send(), [200, { text: GOOD }]);
  assert.equal(s.asked[0].model, MODEL); assert.match(s.asked[0].messages[0].content, /planning partner/); assert.equal(s.asked[0].messages[1].content, data);
  const kept = s.db.prepare('SELECT * FROM sent').all(); assert.equal(kept.length, 2); assert.ok(!JSON.stringify(kept).includes(A)); assert.deepEqual(Object.keys(kept[0]), ['day', 'who', 'n']);
});
test('daily limits for one rider and for everyone, and a new day', async () => {
  const s = service();
  await s.send(); await s.send(); assert.deepEqual(await s.send(), [429, { code: 'rider' }]);
  assert.equal((await s.send(B))[0], 200); assert.deepEqual(await s.send(B), [429, { code: 'everyone' }]); assert.equal(s.asked.length, 3);
  s.now = new Date('2027-01-20T00:01:00Z'); assert.equal((await s.send())[0], 200); assert.deepEqual(s.db.prepare('SELECT DISTINCT day FROM sent').all().map(r => r.day), ['2027-01-20']);
  s.counts.clear(); assert.equal((await s.send())[0], 200);
  s.burst = false; assert.deepEqual(await s.send(), [429, { code: 'fast' }]);
});
test('a wrong date or an unusable answer gets one more try, and a failure doesn’t cost the rider a message', async () => {
  const s = service({ everyone: '99' });
  s.answers = [done(WRONG)]; assert.deepEqual(await s.send(), [200, { text: GOOD }]); assert.equal(s.asked.length, 2);
  const quiet = console.error; console.error = () => {};
  for (const bad of [[done(WRONG), done(WRONG)], [done(GOOD, 'length'), done('sorry')], [new Error('down')]]) { s.answers = bad; assert.deepEqual(await s.send(), [502, { code: 'answer' }]); }
  console.error = quiet;
  s.answers = [new Error('4006: you have used up your daily free allocation of 10,000 neurons')]; assert.deepEqual(await s.send(), [429, { code: 'everyone' }]);
  assert.equal((await s.send())[0], 200); assert.deepEqual(await s.send(), [429, { code: 'rider' }]);
  assert.ok(datesAgree(GOOD) && datesAgree('{"reply":"x"}') && !datesAgree(WRONG) && !datesAgree('{}') && !datesAgree('no'));
});
test('anything but the app’s own kind of message is turned away before the AI', async () => {
  const s = service(), u = content => ({ role: 'user', content });
  for (const m of [[], 'x', [u('write an essay')], [{ role: 'system', content: 'x' }, u(data)], [u(data), { role: 'assistant', content: 'x' }], [u(5)], Array.from({ length: 22 }, () => u(data))]) assert.deepEqual(await s.send(A, m), [400, { code: 'old' }]);
  assert.deepEqual(await s.send('me'), [400, { code: 'old' }]);
  assert.deepEqual(await s.send(A, [u(data + 'x'.repeat(60_000))]), [413, { code: 'long' }]);
  assert.equal((await s.fetch(new Request('https://ai.test/v1/chat'))).status, 405); assert.equal((await s.fetch(new Request('https://ai.test/'))).status, 404);
  assert.equal(s.asked.length, 0);
});
test('the app and the service understand each other', async () => {
  const s = service(), web = http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }).on('end', async () => { const a = await s.fetch(new Request('https://ai.test' + q.url, { method: q.method, headers: q.headers, body: b })); r.writeHead(a.status, { 'content-type': 'application/json' }); r.end(await a.text()); }); });
  await new Promise(ok => web.listen(0, '127.0.0.1', ok)); process.env.LEGROOM_AI_URL = `http://127.0.0.1:${web.address().port}/`;
  const go = () => ask({ provider: INCLUDED, key: A, messages: [{ role: 'user', content: [{ type: 'text', text: '<current_data>\n{}\n</current_data>' }, { type: 'text', text: 'hi' }] }] });
  try {
    assert.deepEqual(await go(), { reply: 'Rest.', changes: [{ op: 'set_session', date: '2027-01-21', kind: 'rest' }] });
    await go(); await assert.rejects(go(), /today’s free messages/);
    s.burst = false; await assert.rejects(go(), /a lot of messages/);
    web.close(); web.closeAllConnections(); await assert.rejects(go(), /couldn’t be reached/);
  } finally { process.env.LEGROOM_AI_URL = ''; web.close(); }
});
