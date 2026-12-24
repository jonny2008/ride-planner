// Packs server/ and shared/ into one script for the iPhone app. The code there is used as it is.
// Only what a phone doesn't have (Node, Express, folders) is swapped for a small stand-in from shims/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url)), shim = n => path.join(here, 'shims', n);
const root = path.join(here, '../..');
const swap = {
  express: 'express.js', 'node:sqlite': 'sqlite.js', 'node:fs': 'node.js', 'node:fs/promises': 'node.js', 'node:os': 'node.js', 'node:path': 'path.js', 'node:url': 'node.js', 'node:crypto': 'node.js',
  '@anthropic-ai/sdk': 'anthropic.js',
};
const files = { 'server/calendar.js': 'calendar.js', 'server/folders.js': 'folders.js', 'server/device.js': 'device.js', 'server/outbox.js': 'outbox.js', 'server/seal.js': 'seal.js' };

export const out = path.join(here, '../RidePlanner/Resources/core.js');
await build({
  entryPoints: [path.join(here, 'entry.js')], outfile: out, bundle: true, format: 'iife', platform: 'browser', target: 'safari17', charset: 'utf8', legalComments: 'none', minifySyntax: true, minifyWhitespace: true, logLevel: 'warning',
  define: { 'import.meta.url': '"file:///app/server/app.js"' },
  // Only packages that server/ itself uses come from the main node_modules.
  nodePaths: [path.join(root, 'node_modules'), path.join(here, 'node_modules')],
  plugins: [{
    name: 'phone', setup(b) {
      b.onResolve({ filter: /.*/ }, a => {
        if (a.importer.includes(`${path.sep}shims${path.sep}`)) return; // a stand-in may use the real thing
        if (Object.hasOwn(swap, a.path)) return { path: shim(swap[a.path]) };
        if (!a.path.startsWith('.')) return;
        const file = path.relative(root, path.join(a.resolveDir, a.path)).split(path.sep).join('/');
        if (Object.hasOwn(files, file)) return { path: shim(files[file]) };
        if (file === 'shared/engine.js' && a.importer.endsWith(path.join('server', 'week.js'))) return { path: shim('engine.js') };
      });
    },
  }],
});
