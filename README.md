# Gemini-Task-Auto

A lightweight Manifest V3 browser extension for `https://gemini.google.com/*` that automates repetitive confirmation prompts (`Allow`, `Allow once`, `Confirm`) with a tactile switchboard UI, a built-in safety guard, thread-level scoping, and bespoke 3D icons rendered headlessly in Blender.

## Features

- **1-Click Master Switch & Shortcut**: Toggle auto-confirm instantly from the popup, the in-page Shadow DOM HUD, or `Alt+Shift+A`.
- **Context-Aware Confirmation Matching**: Inspects Gemini light DOM and open Shadow DOMs via `MutationObserver` (zero polling intervals), matching confirmation buttons only inside dialog/overlay cards or alongside paired negative actions (`Don't allow`, `Cancel`, `Deny`), while ignoring chat history, code blocks, composers, and sidebars.
- **Safety Guard (Opt-In)**: Auto-allow runs uninterrupted by default (including `Run Command` prompts containing flags like `--delete-branch`), with an optional Safety Guard toggle in the switchboard to hold confirmations containing destructive keywords (`delete`, `permanently`, `remove all`, `revoke`, `purchase`, `payment`, `billing`, `sign out`, `clear all`, `overwrite`).
- **Burst Circuit Breaker & Cooldown**: Prevents runaway confirmation loops by enforcing per-action cooldowns and tripping a circuit breaker when burst thresholds are exceeded.
- **Thread Scoping & Snooze**: Run across all Gemini chats or pin specific conversation IDs (e.g., `2d1fa03f3ac8dfdf`), and pause with timed snooze (`5m` / `15m`).
- **Interactive Element Picker & Dry-Run Mode**: Target any custom control directly on the page to create a resilient CSS selector rule, or preview matches without clicking.
- **Audit Ledger & JSON Backup**: Inspect every confirmed, held, dry-run, and tripped event in the switchboard options page, and export/import validated JSON backups.
- **Handcrafted Blender 3D Assets**: All extension and in-app icons are modeled in Python `bmesh` and rendered headlessly via Blender 5.1 Cycles (`assets/icons/`).

## Installation (Unpacked)

1. Install dependencies and build the extension bundle into `dist/`:
   ```bash
   npm install
   npm run build
   ```
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` directory in this repository.

## Regenerating 3D Icons with Blender

All 16 RGBA PNG icons and the master `.blend` scene (`assets/blender/studio_icons.blend`) are generated headlessly via local Blender 5.1:

```bash
npm run build:icons
```

## Development & Verification

```bash
npm run typecheck      # Strict TypeScript check
npm run build          # Production esbuild bundle into dist/ (~50 KB total JS)
npm run test:coverage  # Vitest unit, integration, and chaos suite (100% coverage threshold)
npm run verify         # Full typecheck + build + 100% coverage verification
```
