import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { diff, links } from '../shared/engine.js';
import { LEVELS, TOPICS } from '../shared/science.js';
import { NAME, build } from '../site/build.mjs';

const out = build(mkdtempSync(path.join(tmpdir(), 'ride-site-'))), read = f => readFileSync(path.join(out, f), 'utf8');
after(() => rmSync(out, { recursive: true, force: true }));
const sample = await import(pathToFileURL(path.join(out, 'sample.js')));

test('every button on the sample week moves a ride, and the plan stays free of clashes', () => {
  const before = sample.planFor(sample.fresh()).plan;
  for (const [id, t] of Object.entries(sample.TWISTS)) {
    const { week, plan } = sample.planFor({ ...sample.fresh(), ...(t.sleep ? { sleep: t.sleep } : { on: [id] }) });
    assert.ok(diff(before, plan).length, id);
    plan.days.forEach((d, i) => { if (d.start != null) for (const e of week.days[i].events) assert.ok(d.start >= e.end || d.start + d.min <= e.start, `${id}: ${d.kind} over ${e.title}`); });
  }
});

test('a whole blocked week still gives a plan, and blocking never covers a commitment', () => {
  const blocked = [0, 1, 2, 3, 4, 5, 6].flatMap(i => [0, 1, 2].map(n => `${i}-${n}`)), { week, plan } = sample.planFor({ ...sample.fresh(), blocked });
  assert.equal(plan.days.length, 7);
  assert.ok(plan.days.every(d => !d.min));
  for (const day of week.days) day.events.forEach((e, k) => assert.ok(!k || e.start >= day.events[k - 1].end));
});

test('the page has every file it names and loads nothing from outside', () => {
  const html = read('index.html').replace(/<link rel="canonical"[^>]+>/, ''), css = read('style.css');
  const files = [...html.matchAll(/(?:src|srcset|href)="(?!mailto:)([^"#]+)"/g), ...css.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]);
  assert.ok(files.length >= 6);
  for (const f of files) { assert.doesNotMatch(f, /^(https?:)?\/\//); assert.ok(existsSync(path.join(out, f)), f); }
  for (const f of ['site.js', 'sample.js', 'engine.js']) assert.doesNotMatch(read(f), /fetch\(|https?:\/\/|document\.cookie|localStorage/, f);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.match(html, new RegExp(`id="${id}"`));
});

test('the product name is set in one place', () => {
  assert.ok(read('index.html').includes(`<title>${NAME}`));
  for (const f of ['index.html', 'privacy.html', '404.html']) assert.equal(read(f).match(/class="brand"[^>]*><span>(.*?)<\/span>/)[1].replace(/<\/?b>/g, ''), NAME);
  for (const f of ['index.html', 'privacy.html', '404.html']) assert.doesNotMatch(read(f), /%[A-Z]+%|undefined/, f);
  assert.ok(!readFileSync(new URL('../site/index.html', import.meta.url), 'utf8').includes(NAME));
});

test('a bad night and heavy legs each take over the connection lines', () => {
  const turned = over => { const { week, plan } = sample.planFor({ ...sample.fresh(), ...over }); return links(week, plan).filter(l => l.turned).map(l => l.id); };
  assert.deepEqual(turned({}), []);
  assert.deepEqual(turned({ sleep: sample.TWISTS.sleep.sleep }), ['sleep']);
  assert.deepEqual(turned({ legs: 'heavy' }), ['legs']);
});

test('the scores on the page match the Science page', () => {
  const html = read('index.html'), rows = html.match(/<ol class="scores">.*?<\/ol>/s)[0].split('<div class="mark">').slice(1);
  const wanted = Object.entries(LEVELS).map(([key, [name]], i) => ({ score: 3 - i, name, rules: TOPICS.filter(t => t.level === key).map(t => t.title) }));
  assert.deepEqual(rows.map(r => ({ score: +r.match(/<strong>(\d)/)[1], name: r.match(/<h3>([^<]+)/)[1], rules: [...r.matchAll(/<li>([^<]+)<\/li>/g)].map(m => m[1]) })), wanted);
  for (const [i, r] of rows.entries()) assert.equal(r.split('class="on"').length - 1, 3 - i);
  assert.ok(wanted.every(w => w.rules.length));
  assert.ok(html.includes(`<strong>${TOPICS.filter(t => t.level !== 'ours').length} of ${TOPICS.length}</strong>`));
  for (const t of TOPICS) if (t.level !== 'ours') assert.ok(t.sources.length, t.title);
});

test('the site is ready for a public host', () => {
  assert.match(read('_headers'), /default-src 'none'; script-src 'self'/);
  assert.match(read('_headers'), /no-transform/);
  assert.match(read('index.html'), /href="privacy\.html"/);
  for (const f of ['index.html', 'privacy.html', '404.html']) assert.doesNotMatch(read(f), / style="|<script>|<style/, f); // the policy in _headers would block these
});
