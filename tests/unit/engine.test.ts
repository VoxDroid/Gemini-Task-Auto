import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoConfirmEngine, HEARTBEAT_INTERVAL_MS } from '../../src/core/engine';
import { createDefaultConfig } from '../../src/shared/defaults';
import { createGeminiShell, createPermissionDialog } from '../helpers/gemini-dom';

describe('core/engine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('auto-confirms matching dialogs via MutationObserver, respects dry-run, safety guard, and scope', async () => {
    const shell = createGeminiShell('https://gemini.google.com/app/2d1fa03f3ac8dfdf');
    const audits: string[] = [];
    const statuses: boolean[] = [];
    const config = createDefaultConfig();
    config.confirmDelayMs = 40;

    const engine = new AutoConfirmEngine(config, {
      onAudit: (e) => audits.push(e.outcome),
      onStatusChange: (s) => statuses.push(s.enabled),
    });

    engine.start();
    engine.start(); // idempotent start

    // Add a safe Allow dialog
    const d1 = createPermissionDialog({
      body: 'Allow Gemini to read calendar schedule?',
      useCdkOverlay: true,
    });
    const allowClickSpy = vi.fn();
    d1.allowBtn.addEventListener('click', allowClickSpy);
    shell.appendChild(d1.container);

    // Trigger rapid mutations before settle delay expires
    d1.container.setAttribute('class', 'cdk-overlay-pane ready');
    await vi.advanceTimersByTimeAsync(45);

    expect(allowClickSpy).toHaveBeenCalledTimes(1);
    expect(audits).toEqual(['confirmed']);
    expect(engine.getSnapshot().sessionConfirmed).toBe(1);

    // Dry-run mode highlights without clicking
    engine.updateConfig({ ...config, dryRun: true });
    const d2 = createPermissionDialog({ body: 'Allow Gmail draft lookup?' });
    const d2ClickSpy = vi.fn();
    d2.allowBtn.addEventListener('click', d2ClickSpy);
    shell.appendChild(d2.container);
    await vi.advanceTimersByTimeAsync(45);

    expect(d2ClickSpy).not.toHaveBeenCalled();
    expect(d2.allowBtn.style.outline).toContain('2px solid');
    expect(audits).toEqual(['confirmed', 'dry_run']);

    // Safety guard blocks dangerous prompt when enabled
    engine.updateConfig({ ...config, dryRun: false, safetyGuardEnabled: true });
    const d3 = createPermissionDialog({ body: 'Permanently delete all workspace files?' });
    const d3ClickSpy = vi.fn();
    d3.allowBtn.addEventListener('click', d3ClickSpy);
    shell.appendChild(d3.container);
    await vi.advanceTimersByTimeAsync(45);

    expect(d3ClickSpy).not.toHaveBeenCalled();
    expect(audits).toEqual(['confirmed', 'dry_run', 'blocked_safety']);
    expect(engine.getSnapshot().sessionBlocked).toBe(1);

    // SPA URL transition updates scope
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL('https://gemini.google.com/app/otherthread99'),
    });
    window.dispatchEvent(new PopStateEvent('popstate'));
    engine.updateConfig({
      ...config,
      scopeMode: 'pinned',
      pinnedThreads: ['2d1fa03f3ac8dfdf'],
    });
    expect(engine.getSnapshot().inScope).toBe(false);
    expect(engine.scanNow()).toEqual([]);

    // Snoozed & disabled states short-circuit
    engine.updateConfig({
      ...config,
      snoozeUntil: Date.now() + 60000,
    });
    expect(engine.scanNow()).toEqual([]);

    engine.updateConfig({ ...config, enabled: false });
    expect(engine.scanNow()).toEqual([]);

    engine.stop();
    engine.scheduleScan(); // no-op when stopped
  });

  it('trips circuit breaker on burst, resets via resetCircuit or toggle off/on, and logs click_failed', async () => {
    const shell = createGeminiShell();
    const audits: string[] = [];
    const config = createDefaultConfig();
    config.confirmDelayMs = 0;
    config.cooldownMs = 200;
    config.burstLimit = 2;
    config.burstWindowMs = 10000;
    config.rules = [
      {
        id: 'sel-rule',
        name: 'Custom Selector',
        enabled: true,
        mode: 'selector',
        pattern: 'button.burst-btn',
        requireContext: false,
        builtIn: false,
      },
    ];

    const engine = new AutoConfirmEngine(config, {
      onAudit: (e) => audits.push(e.outcome),
    });

    // Add 3 distinct buttons in same scan -> 2 confirmed, 3rd trips circuit
    for (let i = 0; i < 3; i += 1) {
      const d = createPermissionDialog({ body: `Safe prompt ${i}` });
      d.allowBtn.classList.add('burst-btn');
      shell.appendChild(d.container);
    }

    const firstEvents = engine.scanNow(1000);
    expect(firstEvents.map((e) => e.outcome)).toEqual([
      'confirmed',
      'confirmed',
      'circuit_tripped',
    ]);
    expect(engine.getSnapshot(1000).circuitTripped).toBe(true);
    expect(engine.scanNow(1100)).toEqual([]);

    // Toggle off then on clears tripped circuit
    engine.updateConfig({ ...config, enabled: false });
    engine.updateConfig({ ...config, enabled: true });
    expect(engine.getSnapshot().circuitTripped).toBe(false);

    // Explicit resetCircuit while running + click_failed recording
    engine.start();
    engine.resetCircuit();

    shell.innerHTML = '';
    const failDialog = createPermissionDialog({ body: 'Click failure test' });
    failDialog.allowBtn.classList.add('burst-btn');
    failDialog.allowBtn.click = () => {
      throw new Error('broken host click');
    };
    shell.appendChild(failDialog.container);
    const failEvents = engine.scanNow(5000);
    expect(failEvents.map((e) => e.outcome)).toEqual(['click_failed']);

    // Already-handled element cooldown skips silently
    expect(engine.scanNow(5050)).toEqual([]);

    // Repeated scheduleScan throttles cleanly (does not reset pending timer) + heartbeat scans
    engine.scheduleScan();
    engine.scheduleScan();
    await vi.advanceTimersByTimeAsync(10);

    // Heartbeat skips when document.hidden is true, runs when visible
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS + 10);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS + 10);

    // Engine without callbacks handles empty context text safely
    shell.innerHTML = '';
    const quietEngine = new AutoConfirmEngine({ ...config, confirmDelayMs: 0 });
    const bareDialog = document.createElement('div');
    bareDialog.setAttribute('role', 'dialog');
    Object.defineProperty(bareDialog, 'textContent', { configurable: true, value: null });
    const bareBtn = document.createElement('button');
    bareBtn.className = 'burst-btn';
    Object.defineProperty(bareBtn, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 50, height: 24, left: 0, top: 0, right: 50, bottom: 24 }),
    });
    bareDialog.appendChild(bareBtn);
    shell.appendChild(bareDialog);
    expect(quietEngine.scanNow(9000)).toHaveLength(1);

    engine.stop();
    engine.stop(); // idempotent stop when already stopped
    engine.resetCircuit(); // resetCircuit while not running
  });
});
