# Changelog

All notable changes to **Gemini-Task-Auto** are documented in this file.

## [1.0.0] - 2026-12-12

### Added
- **Manifest V3 Auto-Confirm Engine**: Event-driven `MutationObserver` paired with throttled scheduling and a `350ms` active-tab heartbeat across top-level documents, subframes (`all_frames: true`), and open `ShadowRoot` trees on `https://gemini.google.com/*`.
- **Live-Verified Gemini Confirmation Targeting**: First-class built-in selector targeting `section[data-test-id="confirmation-action-card"] button[data-test-id^="confirmation-primary-button"]` alongside label-based rules (`Allow`, `Allow once`, `Allow always`, `Confirm`).
- **Hydration Retry & Burst Circuit Breaker**: `WeakMap`-tracked element retry (up to 3 attempts spaced `1200ms` apart if a button remains mounted before event listeners hydrate), full-card 32-bit FNV-1a fingerprinting, per-card cooldowns, and sliding-window burst circuit protection.
- **Opt-In Safety Guard & Dry-Run Mode**: Configurable danger-keyword hold filter (`delete`, `permanently`, `remove all`, `revoke`, `purchase`, `payment`, `billing`, `sign out`, `clear all`, `overwrite`) and non-clicking visual preview mode.
- **Conversation Scope & Timed Snooze**: Global all-chats mode, pinned conversation allowlist (`2d1fa03f3ac8dfdf`, etc.), `Alt+Shift+A` toggle shortcut, and `5m` / `15m` alarm-backed snooze timers.
- **2D Control Deck, Full-Page Console & Shadow DOM HUD**: Redesigned popup control deck, 2-column configuration & audit ledger console with JSON backup export/import, and draggable Shadow DOM floating status capsule.
- **Headless Blender 5.1 Flat 2D Asset Pipeline**: Reproducible Python `bmesh` orthographic 2D emission icon generator (`scripts/blender/render_icons.py`) producing all 17 RGBA PNG icons.
- **100% Test Coverage Suite**: Unit, end-to-end workflow integration, build/PNG binary header validation, and adversarial chaos/stress tests enforcing 100% statements, branches, functions, and lines.
