import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HUD_SAFE_MARGIN, TaskAutoHud, clampHudPosition } from '../../src/content/hud';
import { bootstrapContent } from '../../src/content/index';
import { CONFIG_STORAGE_KEY, createDefaultConfig } from '../../src/shared/defaults';
import { createChromeMock } from '../helpers/chrome-mock';
import { createGeminiShell, createPermissionDialog, setElementRect } from '../helpers/gemini-dom';

describe('content/hud', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mounts isolated Shadow DOM HUD, renders all status states, drags, shows toasts, and unmounts', () => {
    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;

    const onToggle = vi.fn();
    const onResetCircuit = vi.fn();
    const onSavePosition = vi.fn();

    const hud = new TaskAutoHud({
      onToggle,
      onResetCircuit,
      onSavePosition,
    });

    // Safe no-op before mount
    hud.applyPosition(null);
    hud.setVisible(true);
    hud.updateStatus({
      enabled: true,
      dryRun: false,
      inScope: true,
      snoozed: false,
      circuitTripped: false,
      threadId: 'abc',
      url: 'https://gemini.google.com/app/abc',
      sessionConfirmed: 0,
      sessionBlocked: 0,
      lastEventAt: null,
    });
    hud.showAuditToast({
      id: '1',
      timestamp: 1,
      threadId: null,
      url: '',
      ruleId: 'r',
      ruleName: 'r',
      buttonText: 'Allow',
      outcome: 'confirmed',
      reason: 'ok',
      contextSnippet: '',
    });

    hud.mount(true, { x: 100, y: 120 });
    hud.mount(false, null); // re-mount idempotent update
    hud.setVisible(true);

    const host = document.getElementById('gta-hud-host')!;
    expect(host).not.toBeNull();
    const shadow = host.shadowRoot!;
    const statusEl = shadow.querySelector('.gta-status')!;
    const btns = shadow.querySelectorAll('button');
    btns[0]?.click();
    btns[1]?.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onResetCircuit).toHaveBeenCalledTimes(1);

    // Status variants
    const baseSnap = {
      enabled: true,
      dryRun: false,
      inScope: true,
      snoozed: false,
      circuitTripped: false,
      threadId: 'abc',
      url: 'https://gemini.google.com/app/abc',
      sessionConfirmed: 2,
      sessionBlocked: 0,
      lastEventAt: 100,
    };
    hud.updateStatus(baseSnap);
    expect(statusEl.textContent).toBe('AUTO ON');
    hud.updateStatus({ ...baseSnap, dryRun: true });
    expect(statusEl.textContent).toBe('DRY RUN');
    hud.updateStatus({ ...baseSnap, inScope: false });
    expect(statusEl.textContent).toBe('OUT OF SCOPE');
    hud.updateStatus({ ...baseSnap, snoozed: true });
    expect(statusEl.textContent).toBe('SNOOZED');
    hud.updateStatus({ ...baseSnap, enabled: false });
    expect(statusEl.textContent).toBe('AUTO OFF');
    hud.updateStatus({ ...baseSnap, circuitTripped: true });
    expect(statusEl.textContent).toBe('TRIPPED');

    // Toasts
    hud.showAuditToast({
      id: 't1',
      timestamp: 1,
      threadId: null,
      url: '',
      ruleId: 'r',
      ruleName: 'r',
      buttonText: 'Allow',
      outcome: 'confirmed',
      reason: 'Confirmed',
      contextSnippet: '',
    });
    hud.showAuditToast({
      id: 't2',
      timestamp: 2,
      threadId: null,
      url: '',
      ruleId: 'r',
      ruleName: 'r',
      buttonText: 'Allow',
      outcome: 'blocked_safety',
      reason: 'Held',
      contextSnippet: '',
    });
    const toast = shadow.querySelector('.gta-toast') as HTMLElement;
    expect(toast.style.display).toBe('block');
    vi.advanceTimersByTime(3300);
    expect(toast.style.display).toBe('none');

    // Dragging pill inside safe area
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    setElementRect(host, { left: 100, top: 120, width: 200, height: 40 });
    const pill = shadow.querySelector('.gta-pill')!;
    const PointerEvt = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    pill.dispatchEvent(new PointerEvt('pointerdown', { bubbles: true, clientX: 110, clientY: 130 }));
    window.dispatchEvent(new PointerEvt('pointermove', { bubbles: true, clientX: 160, clientY: 190 }));
    window.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }));
    expect(onSavePosition).toHaveBeenLastCalledWith({ x: 150, y: 180 });

    // Dragging slightly into safe margin smoothly clamps back into safe area
    setElementRect(host, { left: 150, top: 180, width: 200, height: 40 });
    pill.dispatchEvent(new PointerEvt('pointerdown', { bubbles: true, clientX: 150, clientY: 180 }));
    window.dispatchEvent(new PointerEvt('pointermove', { bubbles: true, clientX: 4, clientY: 5 }));
    window.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }));
    expect(onSavePosition).toHaveBeenLastCalledWith({ x: HUD_SAFE_MARGIN, y: HUD_SAFE_MARGIN });
    expect(host.style.transition).toContain('cubic-bezier');
    vi.advanceTimersByTime(270);
    expect(host.style.transition).toBe('none');

    // Dragging far into an off-screen corner smoothly returns to default home dock
    setElementRect(host, { left: 200, top: 200, width: 200, height: 40 });
    pill.dispatchEvent(new PointerEvt('pointerdown', { bubbles: true, clientX: 200, clientY: 200 }));
    window.dispatchEvent(new PointerEvt('pointermove', { bubbles: true, clientX: -120, clientY: -80 }));
    window.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }));
    expect(onSavePosition).toHaveBeenLastCalledWith(null);
    vi.advanceTimersByTime(270);
    expect(host.style.right).toBe(`${HUD_SAFE_MARGIN}px`);
    expect(host.style.bottom).toBe(`${HUD_SAFE_MARGIN}px`);

    // Apply custom position near edge, resize window slightly so it smoothly clamps without snapping home
    hud.applyPosition({ x: 420, y: 360 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 600 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 400 });
    window.dispatchEvent(new Event('resize'));
    expect(host.style.left).toBe(`${600 - 200 - HUD_SAFE_MARGIN}px`);
    expect(host.style.top).toBe(`${400 - 40 - HUD_SAFE_MARGIN}px`);
    expect(host.style.transition).toContain('cubic-bezier');

    // Double-click on button inside pill is ignored; double-click on pill resets position home
    btns[0]?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const callsBeforeReset = onSavePosition.mock.calls.length;
    pill.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onSavePosition.mock.calls.length).toBe(callsBeforeReset + 1);
    expect(onSavePosition).toHaveBeenLastCalledWith(null);

    // Apply far-out-of-bounds position both without and with animation
    hud.applyPosition({ x: 5000, y: 5000 }, false);
    expect(host.style.right).toBe(`${HUD_SAFE_MARGIN}px`);
    hud.applyPosition({ x: 5000, y: 5000 }, true);
    expect(host.style.transition).toContain('cubic-bezier');

    // Pure helper unit assertions
    expect(clampHudPosition({ x: 100, y: 100 }, { width: 1000, height: 800 }, { width: 200, height: 40 })).toEqual({
      x: 100,
      y: 100,
      snappedHome: false,
      clamped: false,
    });
    expect(clampHudPosition({ x: 100, y: 100 }, { width: 1000, height: 800 }, { width: 0, height: 0 })).toEqual({
      x: 100,
      y: 100,
      snappedHome: false,
      clamped: false,
    });

    // Resize while docked at default home position is a safe no-op
    window.dispatchEvent(new Event('resize'));

    hud.unmount();
    hud.unmount(); // idempotent unmount when already detached
    expect(document.getElementById('gta-hud-host')).toBeNull();
  });

  it('handles missing chrome.runtime.getURL gracefully and ignores drag on buttons', () => {
    (globalThis as Record<string, unknown>).chrome = undefined;
    const hud = new TaskAutoHud({
      onToggle: vi.fn(),
      onResetCircuit: vi.fn(),
      onSavePosition: vi.fn(),
    });
    hud.mount(false, null);
    const shadow = document.getElementById('gta-hud-host')!.shadowRoot!;
    const img = shadow.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('assets/icons/lamp-armed.png');
    const btn = shadow.querySelector('button')!;
    const PointerEvt = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    btn.dispatchEvent(new PointerEvt('pointerdown', { bubbles: true }));
    hud.unmount();
  });
});

describe('content/index', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('bootstraps content script in top frame, reacts to storage changes and runtime commands, and suppresses HUD in subframes', async () => {
    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;
    const shell = createGeminiShell('https://gemini.google.com/app/2d1fa03f3ac8dfdf');

    type MsgHandler = (msg: unknown, sender: unknown, sendResponse: (r: unknown) => void) => boolean;
    let runtimeHandler: MsgHandler | null = null;
    (mock.chrome.runtime.onMessage as unknown as {
      addListener: (fn: MsgHandler) => void;
    }).addListener = (fn) => {
      runtimeHandler = fn;
    };
    (mock.chrome.runtime.onMessage as unknown as {
      removeListener: (fn: MsgHandler) => void;
    }).removeListener = () => {
      runtimeHandler = null;
    };

    const handle = await bootstrapContent();
    expect(document.getElementById('gta-hud-host')).not.toBeNull();
    const dispatchMsg: MsgHandler = (msg, sender, respond) =>
      runtimeHandler ? runtimeHandler(msg, sender, respond) : false;

    const shadow = document.getElementById('gta-hud-host')!.shadowRoot!;
    const buttons = shadow.querySelectorAll('button');
    buttons[0]?.click(); // toggle
    await Promise.resolve();
    await Promise.resolve();
    buttons[1]?.click(); // reset circuit

    // Re-enable via storage.onChanged + unrelated area/key ignored
    mock.chrome.storage.onChanged.emit({ other: { oldValue: 1, newValue: 2 } }, 'local');
    const nextCfg = { ...createDefaultConfig(), enabled: true, showHud: true };
    mock.chrome.storage.onChanged.emit(
      { [CONFIG_STORAGE_KEY]: { oldValue: {}, newValue: nextCfg } },
      'sync',
    );

    const responses: unknown[] = [];
    dispatchMsg({ type: 'RESET_CIRCUIT' }, {}, (r) => responses.push(r));
    dispatchMsg({ type: 'GET_TAB_STATUS' }, {}, (r) => responses.push(r));
    dispatchMsg({ type: 'UNKNOWN' }, {}, (r) => responses.push(r));

    const dialog = createPermissionDialog({ body: 'Allow read access?' });
    shell.appendChild(dialog.container);
    dispatchMsg({ type: 'TRIGGER_SCAN' }, {}, (r) => responses.push(r));
    expect(responses.length).toBeGreaterThanOrEqual(3);

    // Save position from HUD drag
    const host = document.getElementById('gta-hud-host')!;
    setElementRect(host, { left: 20, top: 20, width: 200, height: 40 });
    const PointerEvt = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    shadow.querySelector('.gta-pill')!.dispatchEvent(new PointerEvt('pointerdown', { bubbles: true }));
    window.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }));
    await Promise.resolve();

    handle.dispose();
    expect(document.getElementById('gta-hud-host')).toBeNull();

    // Subframe bootstrap omits HUD while running engine
    const origTop = window.top;
    Object.defineProperty(window, 'top', { configurable: true, value: {} });
    const subHandle = await bootstrapContent();
    expect(subHandle.hud).toBeNull();
    expect(document.getElementById('gta-hud-host')).toBeNull();
    mock.chrome.storage.onChanged.emit(
      { [CONFIG_STORAGE_KEY]: { oldValue: {}, newValue: nextCfg } },
      'sync',
    );
    const subDialog = createPermissionDialog({ body: 'Allow subframe action?' });
    shell.appendChild(subDialog.container);
    await vi.advanceTimersByTimeAsync(60);
    subHandle.dispose();
    Object.defineProperty(window, 'top', { configurable: true, value: origTop });

    // Auto-bootstrap on module import when chrome global is present
    vi.resetModules();
    const mod = await import('../../src/content/index');
    const autoHandle = await mod.autoBootstrapPromise;
    autoHandle?.dispose();
  });
});
