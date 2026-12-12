import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectActionCandidates } from '../../src/core/dom-scanner';
import { AutoConfirmEngine } from '../../src/core/engine';
import {
  CURRENT_SCHEMA_VERSION,
  createDefaultConfig,
  isSafeRegexPattern,
  sanitizeConfig,
} from '../../src/shared/defaults';
import { importBackup } from '../../src/shared/storage';
import { createChromeMock } from '../helpers/chrome-mock';
import {
  createGeminiShell,
  createMaterialButton,
  createPermissionDialog,
  createRunCommandCard,
  setElementRect,
} from '../helpers/gemini-dom';

describe('break/chaos-stress-security', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects prototype pollution payloads, ReDoS patterns, and corrupted backups', async () => {
    const mock = createChromeMock();
    const evilJson =
      `{"version":1,"config":{"schemaVersion":${CURRENT_SCHEMA_VERSION},"__proto__":{"polluted":true},"confirmDelayMs":999999,"burstLimit":-50,"rules":[{"id":"evil","name":"ReDoS","enabled":true,"mode":"regex","pattern":"([a-zA-Z]+)*$"}]}}`;

    const res = await importBackup(evilJson, mock.chrome.storage);
    expect(res.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    if (res.ok) {
      expect(res.config.confirmDelayMs).toBe(3000);
      expect(res.config.burstLimit).toBe(1);
      // Malicious ReDoS rule stripped, defaults restored
      expect(res.config.rules.some((r) => r.id === 'evil')).toBe(false);
    }

    expect(isSafeRegexPattern('(a+)+$')).toBe(false);
    expect(isSafeRegexPattern('([0-9]+)*foo')).toBe(false);
    expect(sanitizeConfig(undefined).enabled).toBe(true);
  });

  it('blocks every anti-spoofing trap (chat history, code blocks, sidenav, composer, hidden, disabled, negative labels)', () => {
    const shell = createGeminiShell();
    const config = createDefaultConfig();
    config.confirmDelayMs = 0;
    config.safetyGuardEnabled = true;

    const clickSpies: ReturnType<typeof vi.fn>[] = [];
    const registerTrap = (el: HTMLElement) => {
      const spy = vi.fn();
      el.addEventListener('click', spy);
      clickSpies.push(spy);
    };

    // Trap 1: Allow button inside user-query / chat markdown / code block
    const userQuery = document.createElement('user-query');
    const pre = document.createElement('pre');
    const codeBtn = createMaterialButton('Allow');
    pre.appendChild(codeBtn);
    userQuery.appendChild(pre);
    shell.appendChild(userQuery);
    registerTrap(codeBtn);

    // Trap 2: Hidden / 0x0 / opacity:0 / aria-hidden / inert
    const hiddenDialog = createPermissionDialog({ body: 'Allow hidden?' });
    hiddenDialog.allowBtn.style.opacity = '0';
    registerTrap(hiddenDialog.allowBtn);
    shell.appendChild(hiddenDialog.container);

    const zeroRectDialog = createPermissionDialog({ body: 'Allow zero rect?' });
    setElementRect(zeroRectDialog.allowBtn, { width: 0, height: 0 });
    registerTrap(zeroRectDialog.allowBtn);
    shell.appendChild(zeroRectDialog.container);

    const inertDialog = createPermissionDialog({ body: 'Allow inert?' });
    inertDialog.container.setAttribute('inert', '');
    registerTrap(inertDialog.allowBtn);
    shell.appendChild(inertDialog.container);

    // Trap 3: Disabled & negative buttons
    const disabledDialog = createPermissionDialog({ body: 'Allow disabled?' });
    disabledDialog.allowBtn.setAttribute('aria-disabled', 'true');
    registerTrap(disabledDialog.allowBtn);
    registerTrap(disabledDialog.denyBtn);
    shell.appendChild(disabledDialog.container);

    // Trap 4: Destructive keyword inside dialog
    const dangerDialog = createPermissionDialog({
      body: 'Allow billing purchase of $999?',
    });
    registerTrap(dangerDialog.allowBtn);
    shell.appendChild(dangerDialog.container);

    const engine = new AutoConfirmEngine(config);
    engine.scanNow();

    for (const spy of clickSpies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('survives 5,000-node DOM stress, rapid mutation storms, and infinite Allow spawn loops via Circuit Breaker', async () => {
    const shell = createGeminiShell();
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 5000; i += 1) {
      const div = document.createElement('div');
      div.textContent = `Message node ${i}`;
      fragment.appendChild(div);
    }
    shell.appendChild(fragment);

    const start = performance.now();
    const candidates = collectActionCandidates(document);
    const elapsed = performance.now() - start;
    expect(Array.isArray(candidates)).toBe(true);
    expect(elapsed).toBeLessThan(2000);

    const config = createDefaultConfig();
    config.confirmDelayMs = 20;
    config.cooldownMs = 200;
    config.burstLimit = 4;
    config.burstWindowMs = 10000;

    let spawnCount = 0;
    const audits: string[] = [];
    const engine = new AutoConfirmEngine(config, {
      onAudit: (e) => audits.push(e.outcome),
    });
    engine.start();

    // Infinite spawn loop simulation
    const spawnNext = () => {
      spawnCount += 1;
      const d = createPermissionDialog({
        body: `Allow dynamic task step ${spawnCount}?`,
      });
      d.allowBtn.addEventListener('click', () => {
        if (spawnCount < 15) spawnNext();
      });
      shell.appendChild(d.container);
    };

    // Rapid 100 mutation storm coalesced cleanly
    for (let i = 0; i < 100; i += 1) {
      const span = document.createElement('span');
      span.textContent = String(i);
      shell.appendChild(span);
    }
    spawnNext();

    for (let step = 0; step < 12; step += 1) {
      await vi.advanceTimersByTimeAsync(250);
    }

    expect(audits.filter((a) => a === 'confirmed')).toHaveLength(4);
    expect(audits).toContain('circuit_tripped');
    expect(engine.getSnapshot().circuitTripped).toBe(true);
    expect(spawnCount).toBeLessThan(15);

    engine.stop();
  });

  it('does not starve pending Allow clicks during continuous 10ms streaming mutations', async () => {
    const shell = createGeminiShell();
    const config = createDefaultConfig();
    config.confirmDelayMs = 40;
    const engine = new AutoConfirmEngine(config);
    engine.start();

    const cmd = createRunCommandCard();
    const allowSpy = vi.fn();
    cmd.allowBtn.addEventListener('click', allowSpy);
    shell.appendChild(cmd.card);

    // Emit mutations every 10ms for 150ms -> throttled scan still fires and clicks Allow!
    for (let i = 0; i < 15; i += 1) {
      const token = document.createElement('span');
      token.textContent = `stream-${i}`;
      shell.appendChild(token);
      await vi.advanceTimersByTimeAsync(10);
    }

    expect(allowSpy).toHaveBeenCalledTimes(1);
    engine.stop();
  });

  it('contains zero AI-slop traces or AI attribution in manifest, UI HTML, and source files', () => {
    const forbidden = /\b(chatgpt|openai|claude|anthropic|ai-generated|generated by ai|llm|copilot)\b/i;
    const filesToCheck = [
      resolve('README.md'),
      resolve('CHANGELOG.md'),
      resolve('LICENSE'),
      resolve('docs/ARCHITECTURE.md'),
      resolve('public/manifest.json'),
      resolve('public/popup.html'),
      resolve('public/options.html'),
    ];

    const walkSrc = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walkSrc(full);
        else if (entry.name.endsWith('.ts')) filesToCheck.push(full);
      }
    };
    walkSrc(resolve('src'));

    for (const file of filesToCheck) {
      const content = readFileSync(file, 'utf8');
      expect(forbidden.test(content), `Found forbidden phrase in ${file}`).toBe(false);
    }
  });
});
