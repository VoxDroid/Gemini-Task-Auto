import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as esbuild from 'esbuild';

const rootDir = resolve('.');
const distDir = join(rootDir, 'dist');
const publicDir = join(rootDir, 'public');
const iconsSrcDir = join(rootDir, 'assets', 'icons');
const iconsDistDir = join(distDir, 'assets', 'icons');

rmSync(distDir, { recursive: true, force: true });
mkdirSync(iconsDistDir, { recursive: true });

cpSync(publicDir, distDir, { recursive: true });
cpSync(iconsSrcDir, iconsDistDir, { recursive: true });

const sharedConfig = {
  bundle: true,
  minify: true,
  sourcemap: false,
  target: 'chrome120',
  logLevel: 'silent',
};

await Promise.all([
  esbuild.build({
    ...sharedConfig,
    entryPoints: [join(rootDir, 'src', 'background', 'index.ts')],
    outfile: join(distDir, 'background.js'),
    format: 'esm',
  }),
  esbuild.build({
    ...sharedConfig,
    entryPoints: [join(rootDir, 'src', 'content', 'index.ts')],
    outfile: join(distDir, 'content.js'),
    format: 'iife',
  }),
  esbuild.build({
    ...sharedConfig,
    entryPoints: [join(rootDir, 'src', 'popup', 'index.ts')],
    outfile: join(distDir, 'popup.js'),
    format: 'iife',
  }),
  esbuild.build({
    ...sharedConfig,
    entryPoints: [join(rootDir, 'src', 'options', 'index.ts')],
    outfile: join(distDir, 'options.js'),
    format: 'iife',
  }),
]);

const manifest = JSON.parse(readFileSync(join(distDir, 'manifest.json'), 'utf8'));
const requiredPaths = [
  manifest.background.service_worker,
  manifest.action.default_popup,
  manifest.options_page,
  ...manifest.content_scripts.flatMap((cs) => cs.js),
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
];

for (const rel of requiredPaths) {
  const full = join(distDir, rel);
  if (!existsSync(full)) {
    throw new Error(`Missing required dist asset: ${rel}`);
  }
}

const jsFiles = ['background.js', 'content.js', 'popup.js', 'options.js'];
let totalJsBytes = 0;
console.log('Built Gemini-Task-Auto into dist/:');
for (const file of jsFiles) {
  const bytes = statSync(join(distDir, file)).size;
  totalJsBytes += bytes;
  console.log(`  ${file.padEnd(16)} ${(bytes / 1024).toFixed(2)} KB`);
}
console.log(`  Total JS         ${(totalJsBytes / 1024).toFixed(2)} KB`);
console.log(`  Blender Icons    ${readdirSync(iconsDistDir).length} PNG assets`);
