# Gemini-Task-Auto

A lightweight Manifest V3 browser extension for `https://gemini.google.com/*` that automatically clicks `Allow`, `Allow once`, `Allow always`, and confirmation prompts continuously across all frames and Shadow DOMs, with a tactile switchboard UI and bespoke 3D icons rendered headlessly in Blender.

## Features

- **Absolute Auto-Allow & Shortcut**: Automatically detects and clicks `Allow` / `Allow once` / `Allow always` across Gemini's main document, subframes (`all_frames: true`), custom components (`<gem-button>`, `<md-filled-button>`), and open Shadow DOMs. Toggle instantly from the popup, in-page Shadow DOM HUD, or `Alt+Shift+A`.
- **Throttled Observer + 350ms Heartbeat + Auto-Retry**: Combines a non-starving `MutationObserver` with a lightweight `350ms` heartbeat and automatic hydration retry (up to 3 attempts) so buttons rendered during live streaming or delayed Angular listener hydration are never missed.
- **Icon-Safe & Curly-Apostrophe Negative Guard**: Strips `<mat-icon>` / SVG glyphs when reading button labels and normalizes curly apostrophes (`Don’t allow`) so deny buttons are never clicked.
- **Safety Guard (Opt-In)**: Auto-allow runs uninterrupted by default (including `Run Command` prompts containing flags like `--delete-branch`), with an optional Safety Guard toggle in the switchboard to hold confirmations containing destructive keywords (`delete`, `permanently`, `remove all`, `revoke`, `purchase`, `payment`, `billing`, `sign out`, `clear all`, `overwrite`).
- **Burst Circuit Breaker & Cooldown**: Protects against runaway infinite confirmation loops while using full-card FNV-1a fingerprinting so consecutive `Run Command` cards never stall on cooldown.
- **Thread Scoping, Snooze & Audit Ledger**: Run across all Gemini chats or pin specific conversation IDs (e.g., `2d1fa03f3ac8dfdf`), snooze for `5m` / `15m`, preview in Dry-Run mode, inspect events in the Audit Ledger, and export/import JSON backups.
- **Handcrafted Blender 3D Assets**: All extension and in-app icons are modeled in Python `bmesh` and rendered headlessly via Blender 5.1 Cycles (`assets/icons/`).

## Installation (Unpacked in Brave / Chrome / Edge)

1. Install dependencies and build the extension bundle into `dist/`:
   ```bash
   npm install
   npm run build
   ```
2. Open `brave://extensions` (or `chrome://extensions` / `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` directory in this repository (or click the reload icon on the extension card after rebuilding).

## Regenerating 3D Icons with Blender

All 16 RGBA PNG icons and the master `.blend` scene (`assets/blender/studio_icons.blend`) are generated headlessly via local Blender 5.1:

```bash
npm run build:icons
```

## Development & Verification

```bash
npm run typecheck      # Strict TypeScript check
npm run build          # Production esbuild bundle into dist/
npm run test:coverage  # Vitest unit, integration, and chaos suite (100% coverage threshold)
npm run verify         # Full typecheck + build + 100% coverage verification
```
