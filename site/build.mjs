// Puts the website together in site/dist, ready for any static host: node site/build.mjs
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');

export function build(out = path.join(here, 'dist')) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(path.join(out, 'fonts'), { recursive: true });
  for (const f of ['index.html', 'style.css', 'site.js', 'sample.js', 'icon.svg', 'img']) cpSync(path.join(here, f), path.join(out, f), { recursive: true });
  cpSync(path.join(root, 'shared/engine.js'), path.join(out, 'engine.js')); // the same rules as the app
  const fonts = { '@fontsource-variable/sofia-sans/files/sofia-sans-latin-wght-normal.woff2': 'sofia-sans.woff2', '@fontsource/sofia-sans-condensed/files/sofia-sans-condensed-latin-800-normal.woff2': 'sofia-sans-condensed.woff2', '@fontsource-variable/sofia-sans/LICENSE': 'LICENSE.txt' };
  for (const [from, to] of Object.entries(fonts)) cpSync(path.join(root, 'node_modules', from), path.join(out, 'fonts', to));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Website built in ${build()}`);
