/* Build the standalone static site into dist/.
   src/ is synced from ../tvguide2/src so there is one copy of the app code. */
import { build } from 'esbuild';
import { cp, rm, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';

// Locally the app code lives in the Instinct File project; in CI it is committed here.
const SRC = '../tvguide2/src';
if (existsSync(SRC)) {
  await rm('src', { recursive: true, force: true });
  await cp(SRC, 'src', { recursive: true });
  console.log('src/ synced from ' + SRC);
}

await rm('docs', { recursive: true, force: true });
await mkdir('docs', { recursive: true });

await build({
  entryPoints: ['main.standalone.tsx'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2019',
  jsx: 'automatic',
  outfile: 'docs/app.js',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'css' },
  legalComments: 'none',
});

for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) {
  await cp(`site/${f}`, `docs/${f}`);
}
await cp('site/icons', 'docs/icons', { recursive: true });

const files = ['docs/index.html', 'docs/manifest.webmanifest', 'docs/sw.js', 'docs/app.js', 'docs/app.css'];
for (const f of files) {
  const s = await stat(f);
  console.log(f.padEnd(30), (s.size / 1024).toFixed(1) + ' KB');
}
