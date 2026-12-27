import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

const at = (p) => new URL(`../${p}`, import.meta.url);
await build({ absWorkingDir: import.meta.dirname, entryPoints: { app: '../src/main.js' }, outdir: '../site', bundle: true, minify: true, format: 'iife', target: 'es2024', legalComments: 'none' });
mkdirSync(at('site/fonts'), { recursive: true });
const pack = 'node_modules/@fontsource/m-plus-rounded-1c';
for (const weight of [500, 800, 900]) copyFileSync(at(`${pack}/files/m-plus-rounded-1c-latin-${weight}-normal.woff2`), at(`site/fonts/m-plus-rounded-${weight}.woff2`));
copyFileSync(at(`${pack}/LICENSE`), at('site/fonts/OFL.txt'));
