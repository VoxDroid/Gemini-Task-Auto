import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngHeader(filePath: string): { width: number; height: number; colorType: number } {
  const buf = readFileSync(filePath);
  expect(buf.subarray(0, 8)).toEqual(PNG_MAGIC);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf.readUInt8(25);
  return { width, height, colorType };
}

describe('integration/build-assets', () => {
  it('validates dist/manifest.json, lightweight JS bundles, and Blender RGBA PNG icons', () => {
    const distDir = resolve('dist');
    const manifestPath = join(distDir, 'manifest.json');
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      manifest_version: number;
      name: string;
      background: { service_worker: string };
      action: { default_popup: string; default_icon: Record<string, string> };
      options_page: string;
      icons: Record<string, string>;
      content_scripts: Array<{ js: string[]; matches: string[] }>;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('Gemini-Task-Auto');
    expect(manifest.content_scripts[0]?.matches).toEqual(['https://gemini.google.com/*']);

    const jsFiles = ['background.js', 'content.js', 'popup.js', 'options.js'];
    let totalBytes = 0;
    for (const f of jsFiles) {
      const full = join(distDir, f);
      expect(existsSync(full)).toBe(true);
      totalBytes += statSync(full).size;
    }
    expect(totalBytes).toBeLessThan(100 * 1024);

    expect(existsSync(join(distDir, manifest.action.default_popup))).toBe(true);
    expect(existsSync(join(distDir, manifest.options_page))).toBe(true);

    const expectedSizes: Record<string, number> = {
      'icon-16.png': 16,
      'icon-32.png': 32,
      'icon-48.png': 48,
      'icon-128.png': 128,
      'icon-256.png': 256,
      'icon-power-on.png': 128,
      'icon-power-off.png': 128,
      'icon-bolt.png': 128,
      'icon-shield.png': 128,
      'icon-scope.png': 128,
      'icon-picker.png': 128,
      'icon-log.png': 128,
      'icon-settings.png': 128,
      'icon-pause.png': 128,
      'lamp-armed.png': 128,
      'lamp-idle.png': 128,
      'lamp-blocked.png': 128,
    };

    for (const [filename, expectedPx] of Object.entries(expectedSizes)) {
      const iconPath = join(distDir, 'assets', 'icons', filename);
      expect(existsSync(iconPath)).toBe(true);
      const header = readPngHeader(iconPath);
      expect(header.width).toBe(expectedPx);
      expect(header.height).toBe(expectedPx);
      expect(header.colorType).toBe(6); // RGBA transparent PNG
    }
  });
});
