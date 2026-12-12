import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const rootDir = resolve('.');
const targetsRootDir = join(rootDir, 'dist-targets');
const releaseDir = join(rootDir, 'release');
const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));

const versionTag = (process.env.RELEASE_TAG || `v${pkg.version}`).replace(/^v?/, 'v');

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, baseDir = dir) {
  const entries = readdirSync(dir).sort();
  const files = [];
  for (const name of entries) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...collectFiles(full, baseDir));
    } else {
      files.push({
        fullPath: full,
        zipPath: relative(baseDir, full).split('\\').join('/'),
      });
    }
  }
  return files;
}

function createZipArchive(sourceDir, outZipPath) {
  const files = collectFiles(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const raw = readFileSync(file.fullPath);
    const compressed = deflateRawSync(raw, { level: 9 });
    const nameBuf = Buffer.from(file.zipPath, 'utf8');
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  const zipBuf = Buffer.concat([...localParts, ...centralParts, eocd]);
  writeFileSync(outZipPath, zipBuf);
  return zipBuf.length;
}

const PACKAGES = [
  { target: 'chrome', suffix: 'chrome' },
  { target: 'edge', suffix: 'edge' },
  { target: 'firefox', suffix: 'firefox' },
  { target: 'safari', suffix: 'safari-webext' },
];

mkdirSync(releaseDir, { recursive: true });
console.log(`Packaging Gemini-Task-Auto (${versionTag}) into release/:`);

for (const item of PACKAGES) {
  const sourceDir = join(targetsRootDir, item.target);
  if (!existsSync(sourceDir)) {
    throw new Error(`Missing built target directory: dist-targets/${item.target}. Run "npm run build" first.`);
  }
  const zipName = `Gemini-Task-Auto-${versionTag}-${item.suffix}.zip`;
  const zipPath = join(releaseDir, zipName);
  const bytes = createZipArchive(sourceDir, zipPath);
  console.log(`  ${zipName.padEnd(46)} ${(bytes / 1024).toFixed(2).padStart(7)} KB`);
}
