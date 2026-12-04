import { cp, mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true, filter: path => !path.endsWith('/.assetsignore') });
await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/_worker.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
});
await writeFile('dist/_routes.json', JSON.stringify({
  version: 1,
  include: ['/*'],
  exclude: ['/app.js', '/style.css'],
}));
