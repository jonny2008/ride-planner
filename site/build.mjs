// Puts the website together in site/dist, ready for any static host: node site/build.mjs
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');

export const NAME = 'Ride Planner'; // the product name isn't settled: change it here and the whole page follows

export function build(out = path.join(here, 'dist')) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(path.join(out, 'fonts'), { recursive: true });
  for (const f of ['style.css', 'site.js', 'sample.js', 'icon.svg', 'img']) cpSync(path.join(here, f), path.join(out, f), { recursive: true });
  writeFileSync(path.join(out, 'index.html'), readFileSync(path.join(here, 'index.html'), 'utf8').replaceAll('%NAME%', NAME));
  cpSync(path.join(root, 'shared/engine.js'), path.join(out, 'engine.js')); // the same rules as the app
  const fonts = { 'newsreader/files/newsreader-latin-opsz-normal.woff2': 'newsreader.woff2', 'figtree/files/figtree-latin-wght-normal.woff2': 'figtree.woff2', 'newsreader/LICENSE': 'newsreader-licence.txt', 'figtree/LICENSE': 'figtree-licence.txt' };
  for (const [from, to] of Object.entries(fonts)) cpSync(path.join(root, 'node_modules/@fontsource-variable', from), path.join(out, 'fonts', to));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Website built in ${build()}`);
