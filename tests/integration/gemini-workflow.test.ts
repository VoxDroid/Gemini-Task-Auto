import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackgroundController } from '../../src/background/controller';
import { bootstrapContent } from '../../src/content/index';
import { createDefaultConfig } from '../../src/shared/defaults';
import { createChromeMock } from '../helpers/chrome-mock';
import { createGeminiShell, createMaterialButton, createPermissionDialog } from '../helpers/gemini-dom';

describe('integration/gemini-workflow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs full Gemini task flow: auto-confirm Allow, hold destructive Delete, pin thread, snooze, and resume', async () => {
    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;
    const bg = new BackgroundController(mock.chrome);
    bg.init();
    await bg.handleInstalled();

    const shell = createGeminiShell('https://gemini.google.com/app/2d1fa03f3ac8dfdf');
    const handle = await bootstrapContent();

    // 1. Safe Google Workspace permission dialog appears -> auto-clicked once
    const safeDialog = createPermissionDialog({
      title: 'Google Calendar',
      body: 'Allow Gemini to read upcoming meetings?',
      useCdkOverlay: true,
    });
    const safeClickSpy = vi.fn();
    safeDialog.allowBtn.addEventListener('click', safeClickSpy);
    shell.appendChild(safeDialog.container);
    await vi.advanceTimersByTimeAsync(120);

    expect(safeClickSpy).toHaveBeenCalledTimes(1);
    expect(handle.engine.getSnapshot().sessionConfirmed).toBe(1);

    // 2. Destructive prompt appears -> held by Safety Guard
    const dangerDialog = createPermissionDialog({
      title: 'Delete Drafts',
      body: 'Confirm to permanently delete all workspace drafts?',
      allowLabel: 'Confirm',
    });
    const dangerClickSpy = vi.fn();
    dangerDialog.allowBtn.addEventListener('click', dangerClickSpy);
    shell.appendChild(dangerDialog.container);
    await vi.advanceTimersByTimeAsync(120);

    expect(dangerClickSpy).not.toHaveBeenCalled();
    expect(handle.engine.getSnapshot().sessionBlocked).toBe(1);

    // 3. Verify background audit log captured both events
    const logRes = (await bg.handleMessage({ type: 'GET_AUDIT_LOG' })) as {
      ok: true;
      data: Array<{ outcome: string }>;
    };
    expect(logRes.data.map((e) => e.outcome)).toEqual(['blocked_safety', 'confirmed']);

    // 4. Snooze for 5 minutes -> new Allow dialog is NOT clicked until snooze alarm fires
    await bg.handleMessage({ type: 'SET_SNOOZE', durationMs: 300000 });
    const cfgAfterSnooze = (await bg.handleMessage({ type: 'GET_CONFIG' })) as {
      ok: true;
      data: ReturnType<typeof createDefaultConfig>;
    };
    handle.engine.updateConfig(cfgAfterSnooze.data);

    const snoozedDialog = createPermissionDialog({ body: 'Allow reading contacts?' });
    const snoozedClickSpy = vi.fn();
    snoozedDialog.allowBtn.addEventListener('click', snoozedClickSpy);
    shell.appendChild(snoozedDialog.container);
    await vi.advanceTimersByTimeAsync(120);
    expect(snoozedClickSpy).not.toHaveBeenCalled();

    // Expire snooze and re-sync config -> Allow clicks immediately
    await bg.handleSnoozeExpired();
    const cfgResumed = (await bg.handleMessage({ type: 'GET_CONFIG' })) as {
      ok: true;
      data: ReturnType<typeof createDefaultConfig>;
    };
    handle.engine.updateConfig(cfgResumed.data);
    await vi.advanceTimersByTimeAsync(120);
    expect(snoozedClickSpy).toHaveBeenCalledTimes(1);

    // 5. Pin a different thread -> current thread pauses; stray custom picked button ignored out-of-scope
    const stray = createMaterialButton('Allow');
    shell.appendChild(stray);
    await bg.handleMessage({
      type: 'SET_CONFIG',
      patch: { scopeMode: 'pinned', pinnedThreads: ['other9999'] },
    });
    const pinnedCfg = (await bg.handleMessage({ type: 'GET_CONFIG' })) as {
      ok: true;
      data: ReturnType<typeof createDefaultConfig>;
    };
    handle.engine.updateConfig(pinnedCfg.data);
    expect(handle.engine.getSnapshot().inScope).toBe(false);

    handle.dispose();
  });
});
