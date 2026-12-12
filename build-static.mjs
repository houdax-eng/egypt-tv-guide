/* Build the standalone static site into dist/.
   src/ is synced from ../tvguide2/src so there is one copy of the app code. */
import { build } from 'esbuild';
import { cp, rm, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Locally the app code lives in the Instinct File project; in CI it is committed here.
// Absolute paths on purpose: this script once ran from another cwd and deleted that project's src/.
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '..', 'tvguide2', 'src');
const LOCAL_SRC = resolve(HERE, 'src');
if (SRC !== LOCAL_SRC && existsSync(SRC)) {
  await rm(LOCAL_SRC, { recursive: true, force: true });
  await cp(SRC, LOCAL_SRC, { recursive: true });
  console.log('src/ synced from ' + SRC);
}

const DOCS = resolve(HERE, 'docs');
await rm(DOCS, { recursive: true, force: true });
await mkdir(DOCS, { recursive: true });

await build({
  entryPoints: [resolve(HERE, 'main.standalone.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2019',
  jsx: 'automatic',
  outfile: resolve(DOCS, 'app.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'css' },
  legalComments: 'none',
});

for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) {
  await cp(resolve(HERE, 'site', f), resolve(DOCS, f));
}
await cp(resolve(HERE, 'site', 'icons'), resolve(DOCS, 'icons'), { recursive: true });
await cp(resolve(HERE, 'site', 'ramadan'), resolve(DOCS, 'ramadan'), { recursive: true });
await cp(resolve(HERE, 'site', 'data'), resolve(DOCS, 'data'), { recursive: true });
await cp(resolve(HERE, 'site', 'preview'), resolve(DOCS, 'preview'), { recursive: true });
await cp(resolve(HERE, 'site', 'ramadan-preview.html'), resolve(DOCS, 'ramadan-preview.html'));

const files = ['index.html', 'manifest.webmanifest', 'sw.js', 'app.js', 'app.css'].map((f) => resolve(DOCS, f));
for (const f of files) {
  const s = await stat(f);
  console.log(f.padEnd(30), (s.size / 1024).toFixed(1) + ' KB');
}
