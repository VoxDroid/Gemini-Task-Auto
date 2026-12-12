import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskAutoHud } from '../../src/content/hud';
import { bootstrapContent } from '../../src/content/index';
import { ElementPicker } from '../../src/content/picker';
import { CONFIG_STORAGE_KEY, createDefaultConfig } from '../../src/shared/defaults';
import { createChromeMock } from '../helpers/chrome-mock';
import { createGeminiShell, createMaterialButton, createPermissionDialog, setElementRect } from '../helpers/gemini-dom';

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
    const onStartPicker = vi.fn();
    const onResetCircuit = vi.fn();
    const onSavePosition = vi.fn();

    const hud = new TaskAutoHud({
      onToggle,
      onStartPicker,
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
    btns[2]?.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onStartPicker).toHaveBeenCalledTimes(1);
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

    // Dragging pill
    setElementRect(host, { left: 50, top: 60, width: 200, height: 40 });
    const pill = shadow.querySelector('.gta-pill')!;
    const PointerEvt = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    pill.dispatchEvent(new PointerEvt('pointerdown', { bubbles: true, clientX: 60, clientY: 70 }));
    window.dispatchEvent(new PointerEvt('pointermove', { bubbles: true, clientX: 110, clientY: 130 }));
    window.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }));
    expect(onSavePosition).toHaveBeenCalledTimes(1);

    hud.unmount();
    expect(document.getElementById('gta-hud-host')).toBeNull();
  });

  it('handles missing chrome.runtime.getURL gracefully', () => {
    // Fresh HUD mounted hidden initially, plus pointerdown on a button inside pill does not drag
    const hiddenHud = new TaskAutoHud({
      onToggle: vi.fn(),
      onStartPicker: vi.fn(),
      onResetCircuit: vi.fn(),
      onSavePosition: vi.fn(),
    });
    hiddenHud.mount(false, null);
    const hiddenShadow = document.getElementById('gta-hud-host')!.shadowRoot!;
    const hiddenBtn = hiddenShadow.querySelector('button')!;
    const PointerEvt2 = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    hiddenBtn.dispatchEvent(new PointerEvt2('pointerdown', { bubbles: true }));
    hiddenHud.unmount();

    (globalThis as Record<string, unknown>).chrome = undefined;
    const hud = new TaskAutoHud({
      onToggle: vi.fn(),
      onStartPicker: vi.fn(),
      onResetCircuit: vi.fn(),
      onSavePosition: vi.fn(),
    });
    hud.mount(true, null);
    const img = document.getElementById('gta-hud-host')!.shadowRoot!.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('assets/icons/lamp-armed.png');
    hud.unmount();
  });
});

describe('content/picker & content/index', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('highlights hovered targets, generates rule on click, and cancels on Escape', () => {
    const onPicked = vi.fn();
    const onCancel = vi.fn();
    const picker = new ElementPicker({ onPicked, onCancel });

    picker.cancel(); // no-op when inactive
    picker.start();
    picker.start(); // idempotent
    expect(picker.isActive()).toBe(true);

    const btn = createMaterialButton('Confirm Export');
    btn.setAttribute('data-test-id', 'export-confirm');
    document.body.appendChild(btn);

    const hudDummy = document.createElement('div');
    hudDummy.id = 'gta-hud-host';
    document.body.appendChild(hudDummy);

    // Hover over HUD is ignored, non-HTMLElement target ignored, non-Escape key ignored
    hudDummy.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    // Hover over target highlights it
    btn.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    // Click on HUD is ignored
    hudDummy.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // Escape cancels
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(picker.isActive()).toBe(false);

    // Start again and pick unlabeled span (falls back to 'Custom Target')
    const plainPicker = new ElementPicker({ onPicked: vi.fn() });
    plainPicker.start();
    const unlabeled = document.createElement('span');
    document.body.appendChild(unlabeled);
    unlabeled.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    plainPicker.start();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // Start again and pick button
    picker.start();
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onPicked).toHaveBeenCalledTimes(1);
    expect(onPicked.mock.calls[0]?.[0]).toMatchObject({
      mode: 'selector',
      pattern: 'button[data-test-id="export-confirm"]',
      enabled: true,
    });
  });

  it('bootstraps content script, reacts to storage changes and runtime commands, and disposes cleanly', async () => {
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

    // Trigger HUD toggle & picker via HUD buttons
    const shadow = document.getElementById('gta-hud-host')!.shadowRoot!;
    const buttons = shadow.querySelectorAll('button');
    buttons[0]?.click(); // toggle
    await Promise.resolve();
    await Promise.resolve();
    buttons[1]?.click(); // start picker
    expect(handle.picker.isActive()).toBe(true);
    buttons[2]?.click(); // reset circuit

    // Re-enable via storage.onChanged + unrelated area/key ignored
    mock.chrome.storage.onChanged.emit({ other: { oldValue: 1, newValue: 2 } }, 'local');
    const nextCfg = { ...createDefaultConfig(), enabled: true, showHud: true };
    mock.chrome.storage.onChanged.emit(
      { [CONFIG_STORAGE_KEY]: { oldValue: {}, newValue: nextCfg } },
      'sync',
    );

    // Exercise runtime messages
    const responses: unknown[] = [];
    dispatchMsg({ type: 'CANCEL_PICKER' }, {}, (r) => responses.push(r));
    dispatchMsg({ type: 'START_PICKER' }, {}, (r) => responses.push(r));
    dispatchMsg({ type: 'CANCEL_PICKER' }, {}, (r) => responses.push(r));
    dispatchMsg({ type: 'RESET_CIRCUIT' }, {}, (r) => responses.push(r));
    dispatchMsg({ type: 'GET_TAB_STATUS' }, {}, (r) => responses.push(r));
    dispatchMsg({ type: 'UNKNOWN' }, {}, (r) => responses.push(r));

    const dialog = createPermissionDialog({ body: 'Allow read access?' });
    shell.appendChild(dialog.container);
    dispatchMsg({ type: 'TRIGGER_SCAN' }, {}, (r) => responses.push(r));
    expect(responses.length).toBeGreaterThanOrEqual(6);

    // Pick a custom element to trigger onPicked save
    handle.picker.start();
    const customBtn = createMaterialButton('Sync Now');
    customBtn.setAttribute('data-test-id', 'sync-now');
    shell.appendChild(customBtn);
    customBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await Promise.resolve();

    // Save position from HUD drag
    const host = document.getElementById('gta-hud-host')!;
    setElementRect(host, { left: 20, top: 20, width: 200, height: 40 });
    const PointerEvt = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    shadow.querySelector('.gta-pill')!.dispatchEvent(new PointerEvt('pointerdown', { bubbles: true }));
    window.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }));
    await Promise.resolve();

    handle.dispose();
    expect(document.getElementById('gta-hud-host')).toBeNull();

    // Auto-bootstrap on module import when chrome global is present
    vi.resetModules();
    const mod = await import('../../src/content/index');
    const autoHandle = await mod.autoBootstrapPromise;
    autoHandle?.dispose();
  });
});
