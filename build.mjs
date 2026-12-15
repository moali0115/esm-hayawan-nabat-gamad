import { build } from 'esbuild';
import { mkdirSync, copyFileSync, cpSync, existsSync } from 'node:fs';

mkdirSync('www', { recursive: true });
await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2020'],
  outfile: 'www/app.js',
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
  assetNames: 'fonts/[name]-[hash]',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
});
copyFileSync('index.html', 'www/index.html');
if (existsSync('www/app.css')) console.log('css ok');
console.log('built www/');
