# Changelog

All notable changes to **Gemini-Task-Auto** are documented in this file.

## [1.0.0] - 2026-12-13

### Added
- **Cross-Browser Manifest V3 Engine (Chrome, Brave, Edge, Firefox, Safari)**: Event-driven `MutationObserver` paired with leading-window throttled scheduling and a `350ms` active-tab heartbeat across top-level documents, subframes (`all_frames: true`), and open `ShadowRoot` trees on `https://gemini.google.com/*`.
- **Cross-Browser API Bridge & Multi-Target Packaging**: Promise-native `browser` / `chrome` namespace resolver (`src/shared/browser-api.ts`), multi-browser build pipeline (`scripts/build.mjs`), zero-dependency POSIX ZIP packager (`scripts/package.mjs`), and macOS Safari Xcode converter (`scripts/safari/convert.sh`) verified in CI on `ubuntu-latest` and `macos-latest`.
- **Live-Verified Gemini Confirmation Targeting (Schema v4)**: Built-in rules strictly scoped to live-verified Gemini controls: `[data-test-id="confirmation-action-card"] button[data-test-id^="confirmation-primary-button"]` and exact `Allow` buttons, with icon-stripped label extraction and negative-action (`Don't allow` / `Cancel` / `Deny`) protection.
- **Hydration Retry & Burst Circuit Breaker**: `WeakMap`-tracked element retry (up to 3 attempts spaced `1200ms` apart if a button remains mounted before framework listeners hydrate), full-card 32-bit FNV-1a fingerprinting, per-card cooldowns, and sliding-window burst circuit protection.
- **Opt-In Safety Guard & Dry-Run Mode**: Configurable danger-keyword hold filter (`delete`, `permanently`, `remove all`, `revoke`, `purchase`, `payment`, `billing`, `sign out`, `clear all`, `overwrite`) and non-clicking visual preview mode.
- **Conversation Scope & Timed Snooze**: Global all-chats mode, pinned conversation allowlist (`2d1fa03f3ac8dfdf`, etc.), `Alt+Shift+A` toggle shortcut, and `5m` / `15m` alarm-backed snooze timers.
- **Swiss/Braun Technical Instrument UI & Safe-Area Strip HUD**: Custom Archival Bone (`#F3F1EA`), Carbon Ink (`#141413`), Signal Orange (`#E04826`), and Technical Forest (`#1F7A4C`) popup faceplate, full-page carbon-rail switchboard console, and draggable Shadow DOM strip HUD featuring safe-area clamping, smooth snap-back when dragged into a corner/off-screen, window-resize recovery, double-click home reset, and a dedicated Popup `RESET POS` button.
- **Headless Blender 5.1 Flat 2D Asset Pipeline**: Reproducible Python `bmesh` orthographic 2D emission icon generator (`scripts/blender/render_icons.py`) producing all 17 RGBA PNG icons.
- **100% Test Coverage Suite**: Unit, end-to-end workflow integration, multi-browser manifest/PNG binary validation, and adversarial chaos/stress tests enforcing 100% statements, branches, functions, and lines.
