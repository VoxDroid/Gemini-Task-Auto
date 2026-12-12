<div align="center">
  <img src="assets/icons/icon-128.png" alt="Gemini-Task-Auto Logo" width="88" height="88" />
  <h1>Gemini-Task-Auto</h1>
  <p><strong>Lightning-fast Manifest V3 browser extension that auto-confirms Gemini workspace &amp; command prompts.</strong></p>
  <p>
    <a href="https://github.com/VoxDroid/Gemini-Task-Auto/actions/workflows/ci.yml"><img src="https://github.com/VoxDroid/Gemini-Task-Auto/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <img src="https://img.shields.io/badge/coverage-100%25-10b981?style=flat" alt="100% Coverage" />
    <img src="https://img.shields.io/badge/manifest-v3-0d1117?style=flat" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat" alt="TypeScript Strict" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-10b981?style=flat" alt="MIT License" /></a>
  </p>
  <p>
    <a href="#features">Features</a> •
    <a href="#screenshots">Screenshots</a> •
    <a href="#installation">Installation</a> •
    <a href="#architecture">Architecture</a> •
    <a href="#development--verification">Development</a>
  </p>
</div>

---

## Overview

When running multi-step workspace actions or shell workflows on `https://gemini.google.com/app/*`, Gemini repeatedly pauses execution behind inline **`Run Command`** and tool-approval cards requiring manual **`Allow`** clicks.

**Gemini-Task-Auto** eliminates that bottleneck with an ultra-lightweight (~50 KB total JS, zero runtime dependencies) Manifest V3 extension featuring an instant master switch, live-verified `confirmation-action-card` targeting, per-thread scoping, an opt-in keyword Safety Guard, a sliding-window burst circuit breaker, and custom flat 2D iconography modeled headlessly in Blender 5.1.

---

## Screenshots

### Popup Control Deck & In-Page Floating HUD

| Popup Control Deck (`Armed`) | Live Gemini Confirmation Card + Floating HUD |
| :---: | :---: |
| <img src="docs/screenshots/popup-armed.png" alt="Popup Control Deck" width="380" /> | <img src="docs/screenshots/inpage-hud.png" alt="In-Page Floating HUD" width="540" /> |

### Full-Page Configuration & Audit Console

<p align="center">
  <img src="docs/screenshots/options-console.png" alt="Gemini-Task-Auto Control Console" width="960" />
</p>

### Flat 2D Icon System (Headless Blender 5.1)

<p align="center">
  <img src="docs/screenshots/icon-showcase.png" alt="Flat 2D Blender Icon System" width="960" />
</p>

---

## Features

- **Instant On/Off Master Switch & Shortcut**: Toggle auto-confirmation in one click from the toolbar popup, the in-page floating HUD capsule, or via `Alt+Shift+A`.
- **Live-Verified Gemini Card Targeting**: Directly targets `section[data-test-id="confirmation-action-card"] button[data-test-id^="confirmation-primary-button"]` alongside exact label rules (`Allow`, `Allow once`, `Allow always`, `Confirm`) across light DOM, open Shadow DOMs, and subframes (`all_frames: true`).
- **Zero-Starvation Observer + 350ms Heartbeat**: Uses leading-window throttled `MutationObserver` scheduling backed by a lightweight `350ms` active-tab heartbeat so continuous streaming mutations never starve button detection.
- **Automatic Hydration Retry**: Retries up to 3 times (`1200ms` apart) if a newly mounted `Allow` button has not finished binding its click handler on first pass, while ignoring historical disabled (`disabled=""`, `aria-disabled="true"`) cards.
- **Icon-Clean & Negative-Safe Matching**: Strips `<mat-icon>` and SVG ligature text before reading button labels and normalizes curly apostrophes (`Don’t allow`) so deny/cancel buttons are never triggered.
- **Conversation Scope & Timed Snooze**: Run globally across all Gemini chats or lock execution to a pinned allowlist of specific thread IDs (e.g. `2d1fa03f3ac8dfdf`), plus `5m` / `15m` alarm-backed snooze presets.
- **Opt-In Safety Guard & Burst Circuit Breaker**: Optionally hold prompts containing sensitive keywords (`delete`, `permanently`, `remove all`, `revoke`, `purchase`, `payment`, `billing`, `sign out`, `clear all`, `overwrite`), preview matches in **Dry-Run Mode**, and automatically trip the circuit breaker on runaway prompt loops.
- **Local Audit Ledger & Portable JSON Backups**: Review up to 200 ring-buffered confirmation events by outcome and export/import schema-validated JSON configuration snapshots.

---

## Installation

### Load Unpacked in Brave / Chrome / Edge

1. Clone the repository and build the production `dist/` bundle:
   ```bash
   git clone https://github.com/VoxDroid/Gemini-Task-Auto.git
   cd Gemini-Task-Auto
   npm install
   npm run build
   ```
2. Open your browser's extensions page:
   - **Brave**: `brave://extensions`
   - **Chrome**: `chrome://extensions`
   - **Edge**: `edge://extensions`
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the generated `dist/` folder.
5. Open any `https://gemini.google.com/app/*` conversation — active `Allow` prompts will be confirmed automatically while **Auto-Confirm ON** is active.

---

## Controls & Shortcuts

| Control | Action |
| :--- | :--- |
| `Alt + Shift + A` | Toggle master Auto-Confirm ON / OFF globally across all Gemini tabs |
| **Toolbar Badge** | Displays `ON` (or session confirmed count), `OFF`, `ZZZ` (snoozed), `DRY` (dry-run), or `!` (circuit tripped) |
| **Floating HUD** | Draggable bottom-right Shadow DOM capsule on Gemini showing live status, count, and quick toggle |
| **Pin Thread** | Locks auto-confirmation exclusively to pinned Gemini conversation IDs |
| **Scan Page** | Triggers an immediate on-demand DOM scan on the active Gemini tab |

---

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full engineering diagrams and deep dives into the MV3 message bus, FNV-1a card fingerprinting, rate-limiter hydration retry, and schema migration.

```text
Gemini-Task-Auto/
├── assets/
│   ├── blender/studio_icons.blend     # Generated flat 2D orthographic Blender 5.1 scene
│   └── icons/*.png                    # 17 flat 2D RGBA PNG icons
├── docs/
│   ├── ARCHITECTURE.md                # Detailed runtime & detection architecture
│   └── screenshots/*.png              # 2x Retina UI & iconography screenshots
├── public/
│   ├── manifest.json                  # Manifest V3 configuration
│   ├── popup.html / popup.css         # Toolbar Control Deck UI
│   └── options.html / options.css     # 2-Column Configuration & Audit Console
├── scripts/
│   ├── build.mjs                      # esbuild bundler & manifest verifier
│   ├── capture_screenshots.mjs        # Headless Chromium 2x screenshot generator
│   └── blender/
│       ├── render_icons.py            # Headless Blender 5.1 flat 2D icon generator
│       └── run_blender.mjs            # Cross-shell Blender CLI runner
├── src/
│   ├── background/                    # MV3 Service Worker controller & badge/alarm sync
│   ├── content/                       # Content script bootstrap & Shadow DOM HUD
│   ├── core/                          # Scanner, Matcher, Safety Guard, Rate Limiter, Engine
│   ├── options/                       # Console UI controller
│   ├── popup/                         # Popup deck controller
│   └── shared/                        # Types, Schema v3 sanitizer, Scope parser, Storage, Bus
└── tests/
    ├── unit/                          # Deterministic unit tests for every module
    ├── integration/                   # End-to-end Gemini workflow & PNG/bundle verifiers
    └── break/                         # Fuzzing, ReDoS, 5,000-node stress & anti-spoofing suite
```

---

## Development & Verification

### Commands

```bash
npm run typecheck      # Strict TypeScript type checking (tsc --noEmit)
npm run build          # Bundle minified MV3 extension into dist/
npm run test           # Run Vitest unit, integration, and chaos suites
npm run test:coverage  # Run tests with strict 100% V8 coverage enforcement
npm run verify         # Full pipeline: typecheck + build + 100% coverage test suite
npm run build:icons    # Regenerate all 17 flat 2D PNG icons via headless Blender 5.1
npm run screenshots    # Regenerate 2x Retina documentation screenshots into docs/screenshots/
```

### 100% Test Coverage Standard

`vitest.config.ts` enforces hard **100% thresholds** across **Statements, Branches, Functions, and Lines** on `src/**/*.ts`, backed by adversarial chaos tests covering prototype-pollution payloads, catastrophic-backtracking regex rejection, 5,000-node DOM scan budgets, continuous 10ms streaming mutation storms, spoofing traps inside user prompts/code blocks/sidebars, and runaway prompt circuit-breaking.

---

## Permissions & Privacy

**Gemini-Task-Auto** runs **100% locally** inside your browser with zero external network requests, zero analytics, and zero telemetry.

| Permission | Purpose |
| :--- | :--- |
| `storage` | Persist rules, thread pins, timing thresholds, and the local ring-buffered audit ledger |
| `alarms` | Automatically resume auto-confirmation when a `5m` or `15m` snooze timer expires |
| `activeTab` | Dispatch on-demand `Scan Page` and `Reset` commands from the popup to the active tab |
| `https://gemini.google.com/*` | Inject the confirmation detector and isolated Shadow DOM HUD exclusively on Google Gemini |

---

## License

Released under the [MIT License](LICENSE).
