import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackgroundController } from '../../src/background/controller';
import { bootstrapContent } from '../../src/content/index';
import { createDefaultConfig } from '../../src/shared/defaults';
import { createChromeMock } from '../helpers/chrome-mock';
import { createGeminiShell, createMaterialButton, createPermissionDialog, createRunCommandCard } from '../helpers/gemini-dom';

describe('integration/gemini-workflow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('auto-allows consecutive Run Command cards by default and supports optional Safety Guard, pinning, and snooze', async () => {
    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;
    const bg = new BackgroundController(mock.chrome);
    bg.init();
    await bg.handleInstalled();

    const shell = createGeminiShell('https://gemini.google.com/app/2d1fa03f3ac8dfdf');
    const handle = await bootstrapContent();
    try {
      // 0. Historical disabled Turn 2 card must NOT be clicked
      const historical = createRunCommandCard({
        command: 'git status',
        disabled: true,
      });
      const historicalSpy = vi.fn();
      historical.allowBtn.addEventListener('click', historicalSpy);
      shell.appendChild(historical.card);

      // 1. Exact Run Command card with --delete-branch and "potentially unsafe" -> auto-clicked immediately
      const cmd1 = createRunCommandCard({
        command: 'gh pr merge 44 --merge --delete-branch\ngit checkout main',
      });
      const cmd1AllowSpy = vi.fn();
      const cmd1DenySpy = vi.fn();
      cmd1.allowBtn.addEventListener('click', cmd1AllowSpy);
      cmd1.denyBtn.addEventListener('click', cmd1DenySpy);
      shell.appendChild(cmd1.card);
      await vi.advanceTimersByTimeAsync(70);

      expect(historicalSpy).not.toHaveBeenCalled();
      expect(cmd1AllowSpy).toHaveBeenCalledTimes(1);
      expect(cmd1DenySpy).not.toHaveBeenCalled();

    // 2. Second Run Command card sharing identical >80-char header -> NOT blocked by cooldown!
    const cmd2 = createRunCommandCard({
      command: 'git pull --ff-only origin main\ngit rev-parse --short HEAD',
    });
    const cmd2AllowSpy = vi.fn();
    cmd2.allowBtn.addEventListener('click', cmd2AllowSpy);
    shell.appendChild(cmd2.card);
    await vi.advanceTimersByTimeAsync(70);

    expect(cmd2AllowSpy).toHaveBeenCalledTimes(1);
    expect(handle.engine.getSnapshot().sessionConfirmed).toBe(2);

    // 3. Opt-in Safety Guard enabled -> destructive prompt is held cleanly
    await bg.handleMessage({ type: 'SET_CONFIG', patch: { safetyGuardEnabled: true } });
    const guardedCfg = (await bg.handleMessage({ type: 'GET_CONFIG' })) as {
      ok: true;
      data: ReturnType<typeof createDefaultConfig>;
    };
    handle.engine.updateConfig(guardedCfg.data);

    const dangerDialog = createPermissionDialog({
      title: 'Delete Drafts',
      body: 'Confirm to permanently delete all workspace drafts?',
      allowLabel: 'Confirm',
    });
    const dangerClickSpy = vi.fn();
    dangerDialog.allowBtn.addEventListener('click', dangerClickSpy);
    shell.appendChild(dangerDialog.container);
    await vi.advanceTimersByTimeAsync(70);

    expect(dangerClickSpy).not.toHaveBeenCalled();
    expect(handle.engine.getSnapshot().sessionBlocked).toBe(1);

    // 4. Verify background audit log captured all events
    const logRes = (await bg.handleMessage({ type: 'GET_AUDIT_LOG' })) as {
      ok: true;
      data: Array<{ outcome: string }>;
    };
    expect(logRes.data.map((e) => e.outcome)).toEqual([
      'blocked_safety',
      'confirmed',
      'confirmed',
    ]);

    // 5. Snooze for 5 minutes -> new Allow dialog is NOT clicked until snooze expires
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
    await vi.advanceTimersByTimeAsync(70);
    expect(snoozedClickSpy).not.toHaveBeenCalled();

    // Expire snooze and re-sync config -> Allow clicks immediately
    await bg.handleSnoozeExpired();
    const cfgResumed = (await bg.handleMessage({ type: 'GET_CONFIG' })) as {
      ok: true;
      data: ReturnType<typeof createDefaultConfig>;
    };
    handle.engine.updateConfig(cfgResumed.data);
    await vi.advanceTimersByTimeAsync(70);
    expect(snoozedClickSpy).toHaveBeenCalledTimes(1);

    // 6. Pin a different thread -> current thread goes out-of-scope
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
    } finally {
      handle.dispose();
    }
  });
});
