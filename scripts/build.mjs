import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import * as esbuild from 'esbuild';

const rootDir = resolve('.');
const distDir = join(rootDir, 'dist');
const targetsRootDir = join(rootDir, 'dist-targets');
const publicDir = join(rootDir, 'public');
const iconsSrcDir = join(rootDir, 'assets', 'icons');
const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));
const baseManifest = JSON.parse(readFileSync(join(publicDir, 'manifest.json'), 'utf8'));

const ALL_TARGETS = {
  chrome: {
    label: 'Chrome / Brave',
    esbuildTarget: 'chrome120',
    transformManifest(manifest) {
      const next = structuredClone(manifest);
      next.version = pkg.version;
      next.minimum_chrome_version = '120';
      next.background = { service_worker: 'background.js' };
      return next;
    },
  },
  edge: {
    label: 'Microsoft Edge',
    esbuildTarget: 'edge120',
    transformManifest(manifest) {
      const next = structuredClone(manifest);
      next.version = pkg.version;
      next.minimum_chrome_version = '120';
      next.background = { service_worker: 'background.js' };
      return next;
    },
  },
  firefox: {
    label: 'Mozilla Firefox',
    esbuildTarget: 'firefox121',
    transformManifest(manifest) {
      const next = structuredClone(manifest);
      next.version = pkg.version;
      delete next.options_page;
      next.options_ui = {
        page: 'options.html',
        open_in_tab: true,
      };
      next.background = {
        scripts: ['background.js'],
      };
      next.browser_specific_settings = {
        gecko: {
          id: 'gemini-task-auto@voxdroid.dev',
          strict_min_version: '121.0',
        },
      };
      return next;
    },
  },
  safari: {
    label: 'Apple Safari',
    esbuildTarget: 'safari16.4',
    transformManifest(manifest) {
      const next = structuredClone(manifest);
      next.version = pkg.version;
      delete next.options_page;
      next.options_ui = {
        page: 'options.html',
        open_in_tab: true,
      };
      next.background = {
        service_worker: 'background.js',
      };
      next.icons = {
        ...next.icons,
        '256': 'assets/icons/icon-256.png',
      };
      return next;
    },
  },
};

function parseRequestedTargets() {
  const arg = process.argv.find((a) => a.startsWith('--target='));
  if (!arg) return Object.keys(ALL_TARGETS);
  const raw = arg.slice('--target='.length).trim().toLowerCase();
  if (raw === 'all') return Object.keys(ALL_TARGETS);
  const selected = raw.split(',').map((s) => s.trim()).filter(Boolean);
  for (const name of selected) {
    if (!(name in ALL_TARGETS)) {
      throw new Error(`Unknown build target "${name}". Valid targets: ${Object.keys(ALL_TARGETS).join(', ')}`);
    }
  }
  return selected;
}

function validateTargetOutput(outDir, targetName) {
  const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'));
  const bgFiles = manifest.background?.service_worker
    ? [manifest.background.service_worker]
    : Array.isArray(manifest.background?.scripts)
      ? manifest.background.scripts
      : [];
  const optionsPage = manifest.options_page ?? manifest.options_ui?.page;
  const requiredPaths = [
    ...bgFiles,
    manifest.action?.default_popup,
    optionsPage,
    ...(manifest.content_scripts ?? []).flatMap((cs) => cs.js),
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ].filter(Boolean);

  if (bgFiles.length === 0 || !optionsPage) {
    throw new Error(`[${targetName}] Manifest is missing background entrypoint or options page.`);
  }

  for (const rel of requiredPaths) {
    const full = join(outDir, rel);
    if (!existsSync(full)) {
      throw new Error(`[${targetName}] Missing required built asset: ${rel}`);
    }
  }
}

async function buildTarget(targetName) {
  const spec = ALL_TARGETS[targetName];
  const outDir = join(targetsRootDir, targetName);
  const iconsOutDir = join(outDir, 'assets', 'icons');

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(iconsOutDir, { recursive: true });

  cpSync(publicDir, outDir, { recursive: true });
  cpSync(iconsSrcDir, iconsOutDir, { recursive: true });

  const transformedManifest = spec.transformManifest(baseManifest);
  writeFileSync(
    join(outDir, 'manifest.json'),
    `${JSON.stringify(transformedManifest, null, 2)}\n`,
    'utf8',
  );

  const sharedConfig = {
    bundle: true,
    minify: true,
    sourcemap: false,
    target: spec.esbuildTarget,
    format: 'iife',
    logLevel: 'silent',
  };

  await Promise.all([
    esbuild.build({
      ...sharedConfig,
      entryPoints: [join(rootDir, 'src', 'background', 'index.ts')],
      outfile: join(outDir, 'background.js'),
    }),
    esbuild.build({
      ...sharedConfig,
      entryPoints: [join(rootDir, 'src', 'content', 'index.ts')],
      outfile: join(outDir, 'content.js'),
    }),
    esbuild.build({
      ...sharedConfig,
      entryPoints: [join(rootDir, 'src', 'popup', 'index.ts')],
      outfile: join(outDir, 'popup.js'),
    }),
    esbuild.build({
      ...sharedConfig,
      entryPoints: [join(rootDir, 'src', 'options', 'index.ts')],
      outfile: join(outDir, 'options.js'),
    }),
  ]);

  validateTargetOutput(outDir, targetName);

  const jsFiles = ['background.js', 'content.js', 'popup.js', 'options.js'];
  const totalJsBytes = jsFiles.reduce((sum, file) => sum + statSync(join(outDir, file)).size, 0);
  return { targetName, label: spec.label, outDir, totalJsBytes };
}

const requestedTargets = parseRequestedTargets();
mkdirSync(targetsRootDir, { recursive: true });

const results = await Promise.all(requestedTargets.map((t) => buildTarget(t)));

// Mirror default Chrome/Edge/Brave build into dist/ for unpacked developer loading
if (requestedTargets.includes('chrome')) {
  rmSync(distDir, { recursive: true, force: true });
  cpSync(join(targetsRootDir, 'chrome'), distDir, { recursive: true });
  validateTargetOutput(distDir, 'dist');
}

console.log(`Built Gemini-Task-Auto v${pkg.version} (${results.length} browser targets):`);
for (const r of results) {
  console.log(
    `  ${r.targetName.padEnd(10)} ${(r.totalJsBytes / 1024).toFixed(2).padStart(6)} KB JS  -> dist-targets/${r.targetName}/ (${r.label})`,
  );
}
if (requestedTargets.includes('chrome')) {
  const iconCount = readdirSync(join(distDir, 'assets', 'icons')).length;
  console.log(`  dist/      mirrored from chrome (${iconCount} flat 2D Blender PNG assets)`);
}
