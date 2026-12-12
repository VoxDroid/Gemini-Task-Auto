import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const candidates = [
  process.env.BLENDER_BIN,
  'C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe',
  'blender',
].filter(Boolean);

const blenderBin = candidates.find((p) => p === 'blender' || existsSync(p));
if (!blenderBin) {
  console.error('Blender executable not found.');
  process.exit(1);
}

const scriptPath = resolve('scripts/blender/render_icons.py');
execFileSync(
  blenderBin,
  ['--background', '--factory-startup', '--python-exit-code', '1', '--python', scriptPath],
  { stdio: 'inherit' },
);
