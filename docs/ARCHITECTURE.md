# Architecture & Internals

This document details the runtime architecture, DOM detection mechanics, safety circuit breakers, storage migration strategy, and headless Blender 2D asset pipeline powering **Gemini-Task-Auto**.

---

## 1. Runtime Topology (Manifest V3)

The extension is partitioned into four isolated entry points bundled with `esbuild` (~50 KB total minified JavaScript, zero runtime dependencies):

```mermaid
flowchart LR
  subgraph Browser["Chromium Extension Runtime (MV3)"]
    BG["Background Service Worker\n(background.js)"]
    POP["Popup Control Deck\n(popup.html + popup.js)"]
    OPT["Control Console\n(options.html + options.js)"]
    STORE[("chrome.storage\nsync + local")]
    ALARM["chrome.alarms &\nchrome.commands"]
  end

  subgraph GeminiTab["https://gemini.google.com/*"]
    CS["Content Runtime\n(content.js • all_frames)"]
    ENG["AutoConfirmEngine\n(Observer + 350ms Heartbeat)"]
    HUD["TaskAutoHud\n(Isolated Shadow DOM)"]
    DOM["Gemini Light DOM /\nShadowRoots / Same-Origin Frames"]
  end

  POP <-->|"Typed RuntimeMessage"| BG
  OPT <-->|"Typed RuntimeMessage"| BG
  BG <--> STORE
  ALARM --> BG
  CS <-->|"APPEND_AUDIT / REPORT_TAB_STATUS\nTRIGGER_SCAN / RESET_CIRCUIT"| BG
  STORE -.->|"storage.onChanged"| CS
  CS --> ENG
  CS -->|"window === window.top"| HUD
  ENG -->|"Scan + Safe Click"| DOM
```

### Entry Points
| Bundle | Format | Responsibility |
| :--- | :--- | :--- |
| `src/background/index.ts` | ESM Service Worker | Manages `chrome.storage` reads/writes, `chrome.alarms` snooze expiration (`gta-snooze-end`), `Alt+Shift+A` global toggle command, per-tab telemetry tracking, and toolbar badge state (`ON`, `OFF`, `ZZZ`, `DRY`, `!`, or confirmation count). |
| `src/content/index.ts` | IIFE Content Script | Runs across `https://gemini.google.com/*` (`all_frames: true`, `match_about_blank: true`). Starts `AutoConfirmEngine` in every frame and mounts `TaskAutoHud` strictly in the top window (`window === window.top`). |
| `src/popup/index.ts` | IIFE UI Script | Drives the `380px` toolbar control deck: master toggle, live session counters, active thread pinning, custom 2D switch matrix, snooze presets, instant page scan, and recent activity feed. |
| `src/options/index.ts` | IIFE UI Script | Drives the full-page 2-column console: rule priority management, regex safety validation, thread allowlisting, timing thresholds, outcome-filtered audit ledger, and JSON backup import/export. |

---

## 2. Live Gemini DOM Structure & Exclusion Boundaries

Live inspection of Gemini's workspace task threads (`https://gemini.google.com/app/<threadId>`) reveals two critical structural facts:

1. **Confirmation Action Card Structure**:
   Active `Run Command` and tool-approval prompts render inside `<section data-test-id="model-response">` using semantic `data-test-id` hooks:
   ```html
   <section data-card-style="draftApproval" data-test-id="confirmation-action-card">
     <h3>Run Command</h3>
     <!-- Command preview & working directory -->
     <div data-test-id="confirmation-buttons-row">
       <div>
         <button type="button" data-test-id="confirmation-secondary-button-0">
           <span>Don't allow</span>
         </button>
         <button type="button" data-test-id="confirmation-primary-button-0">
           <span>Allow</span>
         </button>
       </div>
     </div>
   </section>
   ```
   Historical (already-resolved) cards remain mounted in the conversation scroll buffer with the **same** `data-test-id` values, differentiated by `disabled=""` and `aria-disabled="true"`.

2. **Outer Layout Shell (`<side-navigation-v2>`)**:
   In Gemini's 37-level document hierarchy, `<side-navigation-v2>` wraps `<bard-sidenav-container>`, which holds **both** `<bard-sidenav>` (the left navigation drawer) and `<bard-sidenav-content>` (the entire conversation feed). Accordingly, `isExcludedRegion` excludes `bard-sidenav`, `side-navigation-content`, and `nav` while leaving `bard-sidenav-content` unrestricted.

---

## 3. Detection, Unwrapping & Matching Pipeline

```mermaid
flowchart TD
  MUT["DOM Mutation or 350ms Heartbeat"] --> GATE{"Enabled, Not Snoozed,\nIn Thread Scope,\nCircuit Closed?"}
  GATE -- No --> EXIT["Skip Pass"]
  GATE -- Yes --> SCAN["collectActionCandidates()\nReverse-order Light + Shadow + Iframe\n(20,000 node budget)"]
  SCAN --> UNWRAP["resolveClickableTarget()\nUnwrap gem-button / md-* wrappers\nto inner native button"]
  UNWRAP --> FILTER{"!isExcludedRegion &\nisElementVisible &\nisElementInteractive?"}
  FILTER -- No --> NEXT["Next Candidate"]
  FILTER -- Yes --> LABEL["getElementLabel()\nStrip mat-icon / svg glyphs &\nnormalize curly apostrophes"]
  LABEL --> NEG{"isNegativeLabel()?\n(Don't allow / Cancel / Deny)"}
  NEG -- Yes --> NEXT
  NEG -- No --> RULE{"Matches Enabled Rule &\nContext Requirement?"}
  RULE -- No --> NEXT
  RULE -- Yes --> RATE["ActionRateLimiter.checkAndReserve()\nFNV-1a Card Hash + Hydration Retry +\nSliding Burst Window"]
  RATE -- Blocked --> TRIP{"Circuit Tripped?"}
  TRIP -- Yes --> LOG_TRIP["Record circuit_tripped & Halt"]
  TRIP -- No --> NEXT
  RATE -- Allowed --> SAFE{"evaluateSafety()\n(if Safety Guard enabled)"}
  SAFE -- Held --> LOG_SAFE["Outline Amber + Record blocked_safety"]
  SAFE -- Safe --> DRY{"Dry-Run Mode?"}
  DRY -- Yes --> LOG_DRY["Outline Emerald + Record dry_run"]
  DRY -- No --> CLICK["dispatchSafeClick()\nFocus + Center Pointer/Mouse + el.click()"]
  CLICK --> LOG_OK["Record confirmed & Update Badge/HUD"]
```

### Key Reliability Mechanisms
- **Non-Starving Throttled Scheduling**: Streaming responses and progress spinners mutate `class` and `style` attributes every 16–33ms. Unlike a trailing-edge debounce (which resets its timer on every mutation and starves indefinitely during streaming), `AutoConfirmEngine.scheduleScan()` uses leading-window throttling (`if (this.scanTimer !== null) return;`) backed by a `350ms` active-tab heartbeat (`!document.hidden`).
- **Full-Card 32-bit FNV-1a Fingerprinting**: Consecutive `Run Command` cards share identical headers (`"Run Command This action has been flagged as potentially unsafe..."`) and identical button-row footers. `extractContextContainer()` prioritizes `[data-test-id="confirmation-action-card"]` and hashes the entire normalized card text with 32-bit FNV-1a so back-to-back commands with different payloads never collide on cooldown.
- **Automatic Hydration Retry (`WeakMap`)**: If a button is mounted slightly before framework click listeners finish binding, `ActionRateLimiter` permits up to `3` click attempts on that exact `Element` instance spaced `1200ms` apart (only retrying if the button remains connected, visible, and enabled), then caps at `max_attempts` to prevent infinite loops.
- **ReDoS-Safe Custom Regex Validation**: Custom `regex` rules are capped at 120 characters and statically checked against nested-quantifier patterns (`/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*[+*{]/`) before compilation.

---

## 4. Storage Schema & Deterministic Migration

- Configuration is stored under `gtaConfig` in `chrome.storage.sync` and mirrored to `chrome.storage.local` for offline/fallback resilience.
- The audit ledger is stored under `gtaAuditLog` in `chrome.storage.local` (ring-buffered to `200` entries so it never exhausts `chrome.storage.sync` quotas).
- `sanitizeConfig()` enforces strict schema validation (`CURRENT_SCHEMA_VERSION = 4`), stripping unknown or prototype-pollution keys, clamping numeric ranges, and automatically migrating legacy payloads to the live-verified built-in Gemini rules while preserving user-created custom rules and pinned thread lists.

---

## 5. Headless Blender 5.1 Flat 2D Icon Pipeline

All 17 RGBA PNG icons in `assets/icons/` are generated deterministically by `scripts/blender/render_icons.py`:
- **Camera**: Top-down orthographic projection (`type = 'ORTHO'`, `ortho_scale = 2.0`, `location = (0, 0, 5)`, `rotation = (0, 0, 0)`), mapping `[-1, 1]` world coordinates directly to the square pixel grid without perspective distortion.
- **Shading**: Pure `ShaderNodeEmission` (`Strength = 1.0`) fed by exact `sRGB -> Linear` hex conversion under Blender's `Standard` view transform (`exposure = 0.0`, `gamma = 1.0`, `use_denoising = False`, Gaussian `1.15px` anti-aliasing filter), producing crisp flat 2D vector-grade fills with clean alpha silhouettes.
