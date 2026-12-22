// Bundles the preload and renderer so they run under contextIsolation + sandbox.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/preload.js'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: 'dist/preload.js',
  logLevel: 'warning',
});

await build({
  entryPoints: ['src/renderer/app.js'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'chrome120',
  outfile: 'dist/app.js',
  logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"' },
});
console.log('built dist/preload.js and dist/app.js');
