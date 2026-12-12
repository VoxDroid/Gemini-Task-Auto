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
    schemaVersion: 3,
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
    safetyGuardEnabled: true,
    dangerKeywords: ['delete', 'permanently', 'remove all', 'revoke', 'purchase', 'payment', 'billing', 'sign out', 'clear all', 'overwrite'],
    rules: [
      { id: 'rule-gemini-card-primary', name: 'Gemini Confirmation Card', enabled: true, mode: 'selector', pattern: '[data-test-id="confirmation-action-card"] button[data-test-id^="confirmation-primary-button"]', requireContext: false, builtIn: true },
      { id: 'rule-allow', name: 'Allow Action', enabled: true, mode: 'exact', pattern: 'Allow', requireContext: false, builtIn: true },
      { id: 'rule-allow-once', name: 'Allow Once', enabled: true, mode: 'exact', pattern: 'Allow once', requireContext: false, builtIn: true },
      { id: 'rule-allow-always', name: 'Allow Always', enabled: true, mode: 'exact', pattern: 'Allow always', requireContext: false, builtIn: true },
      { id: 'rule-confirm', name: 'Confirm Action', enabled: true, mode: 'exact', pattern: 'Confirm', requireContext: true, builtIn: true },
      { id: 'rule-custom-ci', name: 'Workspace Tool Step', enabled: true, mode: 'exact', pattern: 'Run step', requireContext: true, builtIn: false }
    ]
  };
  const now = new Date('2026-12-12T20:30:15+08:00').getTime();
  const sampleAudit = [
    { id: 'a1', timestamp: now - 12000, threadId: '2d1fa03f3ac8dfdf', url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf', ruleId: 'rule-gemini-card-primary', ruleName: 'Gemini Confirmation Card', buttonText: 'Allow', outcome: 'confirmed', reason: 'Confirmed via rule "Gemini Confirmation Card".', contextSnippet: 'Run Command: gh pr checks 44 --watch' },
    { id: 'a2', timestamp: now - 48000, threadId: '2d1fa03f3ac8dfdf', url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf', ruleId: 'rule-gemini-card-primary', ruleName: 'Gemini Confirmation Card', buttonText: 'Allow', outcome: 'confirmed', reason: 'Confirmed via rule "Gemini Confirmation Card".', contextSnippet: 'Run Command: git pull --ff-only origin main' },
    { id: 'a3', timestamp: now - 135000, threadId: '270be6f07bcddea6', url: 'https://gemini.google.com/app/270be6f07bcddea6', ruleId: 'rule-confirm', ruleName: 'Confirm Action', buttonText: 'Confirm', outcome: 'blocked_safety', reason: 'Held by Safety Guard (keyword: "permanently").', contextSnippet: 'Permanently remove archived workspace artifacts?' },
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
    sessionBlocked: 1,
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
      background: radial-gradient(circle at 50% 18%, #132226 0%, #07090d 70%);
      width: 100%;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    body {
      margin: 0 auto;
      border-radius: 16px;
      border: 1px solid #243042;
      box-shadow: 0 26px 70px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(16, 185, 129, 0.12);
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
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #10b981; }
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
      border-color: #10b981;
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.22);
      background: rgba(16, 185, 129, 0.14);
      color: #a7f3d0;
    }
    /* Simulated Shadow-DOM matched HUD preview in bottom-right */
    .hud-dock {
      position: fixed;
      right: 26px;
      bottom: 24px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
    }
    .gta-toast {
      padding: 9px 13px;
      border-radius: 10px;
      background: #0d1117;
      border: 1px solid #222d3d;
      border-left: 3px solid #10b981;
      color: #e2e8f0;
      font-size: 12px;
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5);
    }
    .gta-pill {
      display: flex;
      align-items: center;
      gap: 9px;
      height: 38px;
      padding: 0 8px 0 12px;
      border-radius: 999px;
      background: #0d1117;
      border: 1px solid #222d3d;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.52);
      color: #f1f5f9;
    }
    .gta-lamp { width: 15px; height: 15px; }
    .gta-status { font-weight: 700; letter-spacing: 0.06em; font-size: 11px; color: #e2e8f0; }
    .gta-count {
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(16, 185, 129, 0.32);
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 11px;
      font-weight: 700;
      color: #34d399;
    }
    .gta-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 25px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid #2b374b;
      background: #161d28;
      color: #f1f5f9;
      font-size: 11px;
      font-weight: 600;
    }
    .gta-btn img { width: 18px; height: 12px; object-fit: contain; }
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
  <title>2D Icon System</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #090c10;
      background-image: radial-gradient(700px 240px at 25% 0%, rgba(16, 185, 129, 0.10), transparent 70%);
      color: #f1f5f9;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 32px 36px;
      height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .head h1 { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
    .head p { font-size: 12.5px; color: #7c8ba1; margin-top: 2px; }
    .tag {
      font-family: "JetBrains Mono", "Consolas", monospace;
      font-size: 11px;
      padding: 5px 11px;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(16, 185, 129, 0.35);
      color: #6ee7b7;
    }
    .grid-layout {
      display: grid;
      grid-template-columns: 240px 1fr;
      gap: 20px;
      align-items: stretch;
    }
    .hero-tile {
      background: #10151d;
      border: 1px solid #1e2736;
      border-radius: 16px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      text-align: center;
    }
    .hero-tile img { width: 124px; height: 124px; }
    .hero-tile strong { font-size: 14px; }
    .hero-tile span { font-family: "JetBrains Mono", monospace; font-size: 11px; color: #7c8ba1; }
    .sub-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
    }
    .tile {
      background: #10151d;
      border: 1px solid #1e2736;
      border-radius: 12px;
      padding: 14px 10px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 9px;
    }
    .tile img { width: 38px; height: 38px; object-fit: contain; }
    .tile span { font-size: 11px; font-weight: 600; color: #cbd5e1; }
    .foot {
      display: flex;
      justify-content: space-between;
      font-family: "JetBrains Mono", monospace;
      font-size: 11px;
      color: #7c8ba1;
    }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <h1>Gemini-Task-Auto • Flat 2D Icon System</h1>
      <p>Procedurally modeled in Python bmesh &amp; rendered via headless Blender 5.1 orthographic Cycles</p>
    </div>
    <span class="tag">ORTHO 2D • RGBA PNG</span>
  </div>
  <div class="grid-layout">
    <div class="hero-tile">
      <img src="/assets/icons/icon-256.png" alt="Master App Icon" />
      <div>
        <strong>Master Project Mark</strong>
        <br />
        <span>16 / 32 / 48 / 128 / 256 px</span>
      </div>
    </div>
    <div class="sub-grid">
      ${tiles
        .map(
          ([file, label]) => `
        <div class="tile">
          <img src="/assets/icons/${file}" alt="${label}" />
          <span>${label}</span>
        </div>`,
        )
        .join('')}
    </div>
  </div>
  <div class="foot">
    <span>scripts/blender/render_icons.py</span>
    <span>Palette: #0D1117 • #10B981 • #F59E0B • #CBD5E1</span>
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
  { route: '/preview/popup', file: 'popup-armed.png', width: 450, height: 790 },
  { route: '/preview/options', file: 'options-console.png', width: 1280, height: 1120 },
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
