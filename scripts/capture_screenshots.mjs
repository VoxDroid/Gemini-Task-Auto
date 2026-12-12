import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const rootDir = resolve('.');
const distDir = join(rootDir, 'dist');
const outDir = join(rootDir, 'docs', 'screenshots');

const browserCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

const browserBin = browserCandidates.find((p) => existsSync(p));
if (!browserBin) {
  throw new Error('No Chromium browser found to capture screenshots.');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const MOCK_CHROME_SCRIPT = `
<script>
(() => {
  const sampleConfig = {
    schemaVersion: 4,
    enabled: true,
    dryRun: false,
    strictContext: false,
    showHud: true,
    hudPosition: null,
    scopeMode: 'all',
    pinnedThreads: ['2d1fa03f3ac8dfdf', '270be6f07bcddea6'],
    confirmDelayMs: 40,
    cooldownMs: 300,
    burstLimit: 30,
    burstWindowMs: 10000,
    snoozeUntil: null,
    safetyGuardEnabled: false,
    dangerKeywords: ['delete', 'permanently', 'remove all', 'revoke', 'purchase', 'payment', 'billing', 'sign out', 'clear all', 'overwrite'],
    rules: [
      { id: 'rule-gemini-card-primary', name: 'Gemini Confirmation Card', enabled: true, mode: 'selector', pattern: '[data-test-id="confirmation-action-card"] button[data-test-id^="confirmation-primary-button"]', requireContext: false, builtIn: true },
      { id: 'rule-allow', name: 'Allow Action', enabled: true, mode: 'exact', pattern: 'Allow', requireContext: false, builtIn: true }
    ]
  };
  const now = new Date('2026-12-12T20:30:15+08:00').getTime();
  const sampleAudit = [
    { id: 'a1', timestamp: now - 12000, threadId: '2d1fa03f3ac8dfdf', url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf', ruleId: 'rule-gemini-card-primary', ruleName: 'Gemini Confirmation Card', buttonText: 'Allow', outcome: 'confirmed', reason: 'Confirmed via rule "Gemini Confirmation Card".', contextSnippet: 'Run Command: gh pr checks 44 --watch' },
    { id: 'a2', timestamp: now - 48000, threadId: '2d1fa03f3ac8dfdf', url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf', ruleId: 'rule-gemini-card-primary', ruleName: 'Gemini Confirmation Card', buttonText: 'Allow', outcome: 'confirmed', reason: 'Confirmed via rule "Gemini Confirmation Card".', contextSnippet: 'Run Command: git pull --ff-only origin main' },
    { id: 'a3', timestamp: now - 135000, threadId: '270be6f07bcddea6', url: 'https://gemini.google.com/app/270be6f07bcddea6', ruleId: 'rule-gemini-card-primary', ruleName: 'Gemini Confirmation Card', buttonText: 'Allow', outcome: 'confirmed', reason: 'Confirmed via rule "Gemini Confirmation Card".', contextSnippet: 'Run Command: git status --short' },
    { id: 'a4', timestamp: now - 240000, threadId: '270be6f07bcddea6', url: 'https://gemini.google.com/app/270be6f07bcddea6', ruleId: 'rule-allow', ruleName: 'Allow Action', buttonText: 'Allow', outcome: 'confirmed', reason: 'Confirmed via rule "Allow Action".', contextSnippet: 'Run Command: npm run test:coverage' }
  ];
  const sampleTabStatus = {
    tabId: 1,
    url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf',
    threadId: '2d1fa03f3ac8dfdf',
    active: true,
    inScope: true,
    snoozed: false,
    circuitTripped: false,
    sessionConfirmed: 18,
    sessionBlocked: 0,
    lastEventAt: now - 12000
  };
  window.chrome = {
    runtime: {
      getURL: (p) => '/' + p.replace(/^\\/+/, ''),
      openOptionsPage: async () => {},
      onMessage: { addListener: () => {}, removeListener: () => {} },
      sendMessage: async (msg) => {
        if (msg.type === 'GET_CONFIG') return { ok: true, data: sampleConfig };
        if (msg.type === 'GET_AUDIT_LOG') return { ok: true, data: sampleAudit };
        if (msg.type === 'GET_TAB_STATUS') return { ok: true, data: sampleTabStatus };
        return { ok: true, data: sampleConfig };
      }
    },
    tabs: {
      query: async () => [{ id: 1, url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf' }]
    },
    storage: {
      sync: { get: async () => ({ gtaConfig: sampleConfig }), set: async () => {} },
      local: { get: async () => ({ gtaConfig: sampleConfig, gtaAuditLog: sampleAudit }), set: async () => {} },
      onChanged: { addListener: () => {}, removeListener: () => {} }
    }
  };
})();
</script>
`;

function buildPopupShowcaseHtml() {
  const raw = readFileSync(join(distDir, 'popup.html'), 'utf8');
  const frameStyle = `
  <style>
    html {
      background-color: #232220;
      background-image: radial-gradient(#353330 1px, transparent 1px);
      background-size: 14px 14px;
      width: 100vw;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0;
      padding: 0;
    }
    body {
      margin: 0;
      box-shadow: 10px 10px 0 #0a0a09;
      overflow: hidden;
    }
  </style>`;
  return raw
    .replace('<head>', '<head><base href="/" />')
    .replace('</head>', `${frameStyle}</head>`)
    .replace('<script src="popup.js"></script>', `${MOCK_CHROME_SCRIPT}<script src="/popup.js"></script>`);
}

function buildOptionsShowcaseHtml() {
  const raw = readFileSync(join(distDir, 'options.html'), 'utf8');
  return raw
    .replace('<head>', '<head><base href="/" />')
    .replace(
      '<script src="options.js"></script>',
      `${MOCK_CHROME_SCRIPT}<script src="/options.js"></script>`,
    );
}

function buildHudShowcaseHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>In-Page HUD Preview</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #131314;
      color: #e3e3e3;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 36px 44px;
      min-height: 100vh;
      position: relative;
      overflow: hidden;
    }
    .thread-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: #9aa0a6;
      background: #1e1f20;
      border: 1px solid #2d2f31;
      padding: 5px 12px;
      border-radius: 999px;
      margin-bottom: 18px;
      font-family: "JetBrains Mono", "Consolas", monospace;
    }
    .dot { width: 8px; height: 8px; border-radius: 2px; background: #e04826; }
    .card {
      max-width: 680px;
      background: #1b1c1d;
      border: 1px solid #2f3134;
      border-radius: 18px;
      padding: 22px 24px;
      box-shadow: 0 16px 40px rgba(0,0,0,0.38);
    }
    .card h3 { font-size: 15px; font-weight: 600; margin-bottom: 6px; color: #f1f3f4; }
    .warn { font-size: 13.5px; color: #c4c7c5; margin-bottom: 16px; }
    .cmd-box {
      background: #131314;
      border: 1px solid #2a2b2e;
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 16px;
    }
    .cmd-title { font-size: 12px; font-weight: 600; color: #e3e3e3; margin-bottom: 4px; }
    .cmd-sub { font-size: 11.5px; color: #8e918f; margin-bottom: 10px; }
    pre {
      background: #1e1f22;
      border-radius: 8px;
      padding: 12px 14px;
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 12px;
      line-height: 1.55;
      color: #d4d4d8;
      margin-bottom: 10px;
    }
    .cwd { font-size: 11.5px; color: #9aa0a6; font-family: "JetBrains Mono", monospace; }
    .footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .risk { font-size: 12px; color: #9aa0a6; }
    .btns { display: flex; gap: 10px; }
    .g-btn {
      padding: 8px 18px;
      border-radius: 999px;
      border: 1px solid #3c4043;
      background: #1f2022;
      color: #e3e3e3;
      font-size: 13px;
      font-weight: 600;
    }
    .g-btn.allow {
      border-color: #e04826;
      box-shadow: 0 0 0 3px rgba(224, 72, 38, 0.28);
      background: rgba(224, 72, 38, 0.16);
      color: #ffd8ce;
    }
    /* Exact Shadow-DOM matched Swiss/Braun HUD preview in bottom-right */
    .hud-dock {
      position: fixed;
      right: 26px;
      bottom: 24px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 6px;
      font-family: "JetBrains Mono", "Cascadia Mono", "Consolas", monospace;
    }
    .gta-toast {
      max-width: 340px;
      padding: 7px 11px;
      border-radius: 2px;
      background: #f3f1ea;
      border: 1.5px solid #141413;
      border-left: 4px solid #1f7a4c;
      color: #141413;
      font-size: 11px;
      font-weight: 600;
      line-height: 1.35;
      box-shadow: 3px 3px 0 rgba(0, 0, 0, 0.55);
    }
    .gta-pill {
      display: flex;
      align-items: center;
      gap: 9px;
      height: 34px;
      padding: 0 7px 0 10px;
      border-radius: 2px;
      background: #141413;
      border: 1.5px solid #353330;
      border-left: 4px solid #e04826;
      box-shadow: 4px 4px 0 rgba(0, 0, 0, 0.55);
      color: #f3f1ea;
    }
    .gta-lamp { width: 13px; height: 13px; object-fit: contain; }
    .gta-status {
      font-weight: 700;
      letter-spacing: 0.09em;
      font-size: 10.5px;
      text-transform: uppercase;
      color: #f3f1ea;
    }
    .gta-count {
      min-width: 22px;
      padding: 2px 6px;
      border-radius: 2px;
      background: #e04826;
      font-size: 10.5px;
      font-weight: 700;
      text-align: center;
      color: #faf9f5;
    }
    .gta-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 22px;
      padding: 0 8px;
      border-radius: 2px;
      border: 1px solid #f3f1ea;
      background: #232220;
      color: #f3f1ea;
      font-family: inherit;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .gta-btn img { width: 17px; height: 11px; object-fit: contain; }
  </style>
</head>
<body>
  <div class="thread-pill"><span class="dot"></span><span>https://gemini.google.com/app/2d1fa03f3ac8dfdf</span></div>
  <section class="card" data-test-id="confirmation-action-card">
    <h3>Run Command</h3>
    <p class="warn">This action has been flagged as potentially unsafe.</p>
    <div class="cmd-box">
      <div class="cmd-title">Command</div>
      <div class="cmd-sub">Verify CI checks and fast-forward main branch</div>
      <pre>set -euo pipefail
gh pr checks 44 --watch --interval 10
git checkout main &amp;&amp; git pull --ff-only origin main
git rev-parse --short HEAD</pre>
      <div class="cwd">• Cwd: /working_dir/c_2d1fa03f3ac8dfdf/workspace</div>
    </div>
    <div class="footer">
      <span class="risk">Review actions and info you may consider sensitive.</span>
      <div class="btns">
        <button class="g-btn" type="button">Don't allow</button>
        <button class="g-btn allow" type="button">Allow</button>
      </div>
    </div>
  </section>

  <div class="hud-dock">
    <div class="gta-toast">Allow: Confirmed via rule "Gemini Confirmation Card" (40ms)</div>
    <div class="gta-pill">
      <img class="gta-lamp" src="/assets/icons/lamp-armed.png" alt="" />
      <span class="gta-status">AUTO ON</span>
      <span class="gta-count">18</span>
      <button class="gta-btn" type="button"><img src="/assets/icons/icon-power-on.png" alt="" /><span>Toggle</span></button>
    </div>
  </div>
</body>
</html>`;
}

function buildIconsShowcaseHtml() {
  const tiles = [
    ['icon-power-on.png', 'Power Engaged'],
    ['icon-power-off.png', 'Power Paused'],
    ['icon-bolt.png', 'Instant Scan'],
    ['icon-shield.png', 'Safety Guard'],
    ['icon-scope.png', 'Thread Scope'],
    ['icon-picker.png', 'Rule Matcher'],
    ['icon-log.png', 'Audit Ledger'],
    ['icon-settings.png', 'Engine Tuning'],
    ['icon-pause.png', 'Timed Snooze'],
    ['lamp-armed.png', 'Armed Lamp'],
    ['lamp-idle.png', 'Idle Lamp'],
    ['lamp-blocked.png', 'Hold Lamp'],
  ];

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>2D Icon Specimen Sheet</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #f3f1ea;
      color: #141413;
      font-family: "Helvetica Neue", "Inter", "Segoe UI", system-ui, sans-serif;
      padding: 24px 28px;
      height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .sheet {
      flex: 1;
      display: flex;
      flex-direction: column;
      border: 2px solid #141413;
      background: #faf9f5;
      box-shadow: 6px 6px 0 #141413;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      background: #141413;
      background-image: radial-gradient(rgba(243, 241, 234, 0.14) 1px, transparent 1px);
      background-size: 8px 8px;
      color: #f3f1ea;
      border-bottom: 2px solid #141413;
    }
    .head h1 {
      font-size: 16px;
      font-weight: 800;
      letter-spacing: -0.02em;
      text-transform: uppercase;
    }
    .head p {
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 10.5px;
      color: #b7b3a9;
      margin-top: 3px;
    }
    .tag {
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      padding: 4px 10px;
      background: #e04826;
      color: #faf9f5;
      text-transform: uppercase;
    }
    .grid-layout {
      flex: 1;
      display: grid;
      grid-template-columns: 236px 1fr;
    }
    .hero-tile {
      background: #ece9df;
      border-right: 2px solid #141413;
      padding: 20px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      text-align: center;
    }
    .hero-tile img { width: 124px; height: 124px; }
    .hero-tile strong {
      display: block;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .hero-tile span {
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 10.5px;
      color: #5b5851;
    }
    .sub-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      grid-template-rows: repeat(3, 1fr);
    }
    .tile {
      background: #faf9f5;
      border-right: 1px solid #c6c1b5;
      border-bottom: 1px solid #c6c1b5;
      padding: 12px 10px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      position: relative;
    }
    .tile:nth-child(4n) { border-right: none; }
    .tile:nth-last-child(-n+4) { border-bottom: none; }
    .tile-idx {
      position: absolute;
      top: 5px;
      left: 7px;
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 9px;
      font-weight: 700;
      color: #8c877c;
    }
    .tile img { width: 38px; height: 38px; object-fit: contain; }
    .tile span.label {
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #141413;
    }
    .foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 16px;
      background: #e5e2d8;
      border-top: 2px solid #141413;
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 10px;
      font-weight: 600;
      color: #141413;
    }
    .swatches {
      display: inline-flex;
      align-items: center;
      gap: 10px;
    }
    .sw {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .sw i {
      display: inline-block;
      width: 9px;
      height: 9px;
      border: 1px solid #141413;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div>
        <h1>Gemini-Task-Auto // 2D Instrument Icon System</h1>
        <p>Flat orthographic Blender 5.1 Cycles renders • Python bmesh procedural geometry</p>
      </div>
      <span class="tag">ORTHO 2D • 17 PNG</span>
    </div>
    <div class="grid-layout">
      <div class="hero-tile">
        <img src="/assets/icons/icon-256.png" alt="Master App Icon" />
        <div>
          <strong>Master Emblem</strong>
          <span>16 / 32 / 48 / 128 / 256 px</span>
        </div>
      </div>
      <div class="sub-grid">
        ${tiles
          .map(
            ([file, label], idx) => `
          <div class="tile">
            <span class="tile-idx">${String(idx + 1).padStart(2, '0')}</span>
            <img src="/assets/icons/${file}" alt="${label}" />
            <span class="label">${label}</span>
          </div>`,
          )
          .join('')}
      </div>
    </div>
    <div class="foot">
      <span>SPEC: scripts/blender/render_icons.py</span>
      <span class="swatches">
        <span class="sw"><i style="background:#141413"></i>#141413</span>
        <span class="sw"><i style="background:#f3f1ea"></i>#F3F1EA</span>
        <span class="sw"><i style="background:#e04826"></i>#E04826</span>
        <span class="sw"><i style="background:#1f7a4c"></i>#1F7A4C</span>
        <span class="sw"><i style="background:#6e6a63"></i>#6E6A63</span>
      </span>
    </div>
  </div>
</body>
</html>`;
}

mkdirSync(outDir, { recursive: true });

const server = createServer((req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0];
  if (urlPath === '/preview/popup') {
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(buildPopupShowcaseHtml());
    return;
  }
  if (urlPath === '/preview/options') {
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(buildOptionsShowcaseHtml());
    return;
  }
  if (urlPath === '/preview/hud') {
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(buildHudShowcaseHtml());
    return;
  }
  if (urlPath === '/preview/icons') {
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(buildIconsShowcaseHtml());
    return;
  }

  const rel = urlPath.replace(/^\/+/, '');
  const distCandidate = join(distDir, rel);
  const assetsCandidate = join(rootDir, rel);
  const filePath = existsSync(distCandidate)
    ? distCandidate
    : existsSync(assetsCandidate)
      ? assetsCandidate
      : null;

  if (!filePath) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const mime = MIME_TYPES[extname(filePath)] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  res.end(readFileSync(filePath));
});

await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
const address = server.address();
const port = typeof address === 'object' && address ? address.port : 0;
const tempProfile = mkdtempSync(join(tmpdir(), 'gta-shots-'));

const jobs = [
  { route: '/preview/popup', file: 'popup-armed.png', width: 460, height: 700 },
  { route: '/preview/options', file: 'options-console.png', width: 1280, height: 1380 },
  { route: '/preview/hud', file: 'inpage-hud.png', width: 980, height: 590 },
  { route: '/preview/icons', file: 'icon-showcase.png', width: 920, height: 480 },
];

try {
  for (const job of jobs) {
    const outPath = join(outDir, job.file);
    const url = `http://127.0.0.1:${port}${job.route}`;
    await execFileAsync(
      browserBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-extensions',
        '--disable-background-networking',
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars',
        '--force-device-scale-factor=2',
        `--user-data-dir=${tempProfile}`,
        `--window-size=${job.width},${job.height}`,
        '--virtual-time-budget=1200',
        `--screenshot=${outPath}`,
        url,
      ],
      { timeout: 20000 },
    );
    console.log(`Captured ${job.file} (${job.width * 2}x${job.height * 2})`);
  }
} finally {
  server.closeAllConnections?.();
  server.close();
  try {
    rmSync(tempProfile, { recursive: true, force: true });
  } catch {
    // Ignore transient Windows file lock during browser shutdown
  }
}
