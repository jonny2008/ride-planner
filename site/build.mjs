// Puts the website together in site/dist, ready for any static host: node site/build.mjs
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPICS } from '../shared/science.js';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');

export const NAME = 'LegRoom'; // the working name for the alpha: change it here and the whole page follows
const MARK = NAME.replace(/^Leg/, '<b>$&</b>'); // the name as a logo: a bold Leg and a lighter Room
const WORDS = { NAME, MARK, SITE: 'https://legroom.me', CONTACT: 'hello@legroom.me', OWNER: 'Johnny' };
// The scores come from the apps' own Science page, so the two can't drift apart.
const rules = level => TOPICS.filter(t => t.level === level), items = level => rules(level).map(t => `<li>${t.title}</li>`).join('');
const papers = [...new Map(TOPICS.flatMap(t => t.sources).map(s => [s.url, s])).values()];
Object.assign(WORDS, { GOOD: items('good'), SOME: items('some'), WEAK: items('weak'), OURS: items('ours'), RULES: TOPICS.length, JUDGED: rules('ours').length, STUDIED: TOPICS.length - rules('ours').length, PAPERS: papers.length, FULL: papers.filter(s => s.full).length, BRIEF: papers.filter(s => !s.full).length });

export function build(out = path.join(here, 'dist')) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(path.join(out, 'fonts'), { recursive: true });
  for (const f of ['style.css', 'site.js', 'sample.js', 'icon.svg', 'img', '_headers']) cpSync(path.join(here, f), path.join(out, f), { recursive: true });
  for (const f of ['index.html', 'privacy.html', '404.html']) writeFileSync(path.join(out, f), readFileSync(path.join(here, f), 'utf8').replace(/%([A-Z]+)%/g, (_, word) => WORDS[word]));
  cpSync(path.join(root, 'shared/engine.js'), path.join(out, 'engine.js')); // the same rules as the app
  const fonts = { 'newsreader/files/newsreader-latin-opsz-normal.woff2': 'newsreader.woff2', 'figtree/files/figtree-latin-wght-normal.woff2': 'figtree.woff2', 'newsreader/LICENSE': 'newsreader-licence.txt', 'figtree/LICENSE': 'figtree-licence.txt' };
  for (const [from, to] of Object.entries(fonts)) cpSync(path.join(root, 'node_modules/@fontsource-variable', from), path.join(out, 'fonts', to));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Website built in ${build()}`);
