import { describe, expect, it, vi } from 'vitest';
import {
  BackgroundController,
  SNOOZE_ALARM_NAME,
  TOGGLE_COMMAND_NAME,
} from '../../src/background/controller';
import type { ExtensionConfig } from '../../src/shared/types';
import { createChromeMock } from '../helpers/chrome-mock';

describe('background/controller & background/index', () => {
  it('initializes, handles commands, alarms, tab removal, and all runtime message routes', async () => {
    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;

    const controller = new BackgroundController(mock.chrome);
    controller.init();

    // Installed
    mock.triggerInstalled();
    await vi.waitFor(() => expect(mock.badgeCalls.length).toBeGreaterThan(0));

    // GET_CONFIG & SET_CONFIG
    const cfgRes = await mock.emitRuntimeMessage({ type: 'GET_CONFIG' });
    expect((cfgRes as { ok: true; data: ExtensionConfig }).data.enabled).toBe(true);

    const setRes = await mock.emitRuntimeMessage({
      type: 'SET_CONFIG',
      patch: { dryRun: true },
    });
    expect((setRes as { ok: true; data: ExtensionConfig }).data.dryRun).toBe(true);
    expect(mock.badgeCalls.some((b) => b.text === 'DRY')).toBe(true);

    await mock.emitRuntimeMessage({ type: 'SET_CONFIG', patch: { dryRun: false } });

    // TOGGLE_ENABLED & keyboard command
    const toggledOff = await mock.emitRuntimeMessage({ type: 'TOGGLE_ENABLED' });
    expect((toggledOff as { ok: true; data: ExtensionConfig }).data.enabled).toBe(false);
    expect(mock.badgeCalls.some((b) => b.text === 'OFF')).toBe(true);

    mock.triggerCommand('other-command');
    mock.triggerCommand(TOGGLE_COMMAND_NAME);
    await vi.waitFor(async () => {
      const res = (await mock.emitRuntimeMessage({ type: 'GET_CONFIG' })) as {
        ok: true;
        data: ExtensionConfig;
      };
      expect(res.data.enabled).toBe(true);
    });

    // Snooze + alarm expiry + clear snooze
    await mock.emitRuntimeMessage({ type: 'SET_SNOOZE', durationMs: 300000 });
    expect(mock.createdAlarms.some((a) => a.name === SNOOZE_ALARM_NAME)).toBe(true);
    expect(mock.badgeCalls.some((b) => b.text === 'ZZZ')).toBe(true);

    mock.triggerAlarm('unrelated');
    mock.triggerAlarm(SNOOZE_ALARM_NAME);
    await vi.waitFor(() => expect(mock.badgeCalls.some((b) => b.text === 'ON')).toBe(true));

    await mock.emitRuntimeMessage({ type: 'SET_SNOOZE', durationMs: null });
    expect(mock.clearedAlarms).toContain(SNOOZE_ALARM_NAME);

    // Untracked active tab returns null status
    const untrackedRes = await mock.emitRuntimeMessage({ type: 'GET_TAB_STATUS', tabId: 888 });
    expect(untrackedRes).toEqual({ ok: true, data: null });

    // Tab status reporting & badge variants
    const missingTabRes = await mock.emitRuntimeMessage(
      {
        type: 'REPORT_TAB_STATUS',
        status: {
          url: 'https://gemini.google.com/app/abc',
          threadId: 'abc',
          active: true,
          inScope: true,
          snoozed: false,
          circuitTripped: false,
          sessionConfirmed: 0,
          sessionBlocked: 0,
          lastEventAt: null,
        },
      },
      {},
    );
    expect(missingTabRes).toEqual({ ok: false, error: 'Missing sender tab id.' });

    await mock.emitRuntimeMessage(
      {
        type: 'REPORT_TAB_STATUS',
        status: {
          url: 'https://gemini.google.com/app/abc',
          threadId: 'abc',
          active: true,
          inScope: true,
          snoozed: false,
          circuitTripped: false,
          sessionConfirmed: 3,
          sessionBlocked: 0,
          lastEventAt: 1000,
        },
      },
      { tab: { id: 7 } as chrome.tabs.Tab },
    );
    expect(mock.badgeCalls.some((b) => b.text === '3' && b.tabId === 7)).toBe(true);

    // Out-of-scope badge
    await mock.emitRuntimeMessage(
      {
        type: 'REPORT_TAB_STATUS',
        status: {
          url: 'https://gemini.google.com/app/abc',
          threadId: 'abc',
          active: true,
          inScope: false,
          snoozed: false,
          circuitTripped: false,
          sessionConfirmed: 0,
          sessionBlocked: 0,
          lastEventAt: null,
        },
      },
      { tab: { id: 7 } as chrome.tabs.Tab },
    );
    expect(mock.badgeCalls.some((b) => b.text === '-' && b.tabId === 7)).toBe(true);

    // Tripped circuit badge
    await mock.emitRuntimeMessage(
      {
        type: 'REPORT_TAB_STATUS',
        status: {
          url: 'https://gemini.google.com/app/abc',
          threadId: 'abc',
          active: true,
          inScope: true,
          snoozed: false,
          circuitTripped: true,
          sessionConfirmed: 0,
          sessionBlocked: 1,
          lastEventAt: 2000,
        },
      },
      { tab: { id: 7 } as chrome.tabs.Tab },
    );
    expect(mock.badgeCalls.some((b) => b.text === '!' && b.tabId === 7)).toBe(true);

    const getTabRes = await mock.emitRuntimeMessage({ type: 'GET_TAB_STATUS' });
    expect((getTabRes as { ok: true; data: { tabId: number } }).data.tabId).toBe(7);

    // Forwarding to active tab
    mock.setTabMessageHandler(async () => ({ ok: true, data: { active: true } }));
    expect(await mock.emitRuntimeMessage({ type: 'RESET_CIRCUIT' })).toEqual({
      ok: true,
      data: { active: true },
    });

    mock.setTabMessageHandler(async () => undefined);
    expect(await mock.emitRuntimeMessage({ type: 'TRIGGER_SCAN', tabId: 7 })).toEqual({
      ok: false,
      error: 'Tab did not respond.',
    });

    // Audit log & backup
    await mock.emitRuntimeMessage({
      type: 'APPEND_AUDIT',
      entry: {
        id: 'a1',
        timestamp: 500,
        threadId: 'abc',
        url: 'https://gemini.google.com/app/abc',
        ruleId: 'rule-allow',
        ruleName: 'Allow Action',
        buttonText: 'Allow',
        outcome: 'confirmed',
        reason: 'ok',
        contextSnippet: 'ctx',
      },
    });
    const logRes = (await mock.emitRuntimeMessage({ type: 'GET_AUDIT_LOG' })) as {
      ok: true;
      data: unknown[];
    };
    expect(logRes.data).toHaveLength(1);
    await mock.emitRuntimeMessage({ type: 'CLEAR_AUDIT_LOG' });

    const expRes = (await mock.emitRuntimeMessage({ type: 'EXPORT_BACKUP' })) as {
      ok: true;
      data: unknown;
    };
    expect(
      await mock.emitRuntimeMessage({
        type: 'IMPORT_BACKUP',
        json: JSON.stringify(expRes.data),
      }),
    ).toMatchObject({ ok: true });
    expect(await mock.emitRuntimeMessage({ type: 'IMPORT_BACKUP', json: '{bad' })).toEqual({
      ok: false,
      error: 'Invalid JSON backup payload.',
    });

    // Tab removed cleanup + missing active tab edge cases
    mock.triggerTabRemoved(7);
    expect(controller.getTrackedTabStatus(7)).toBeNull();
    mock.activeTabs.length = 0;
    expect(await mock.emitRuntimeMessage({ type: 'GET_TAB_STATUS' })).toEqual({
      ok: false,
      error: 'No active tab available.',
    });
    expect(await mock.emitRuntimeMessage({ type: 'RESET_CIRCUIT' })).toEqual({
      ok: false,
      error: 'No active tab available.',
    });

    // Error boundary in handleMessage
    mock.setTabMessageHandler(async () => {
      throw new Error('tab crashed');
    });
    expect(await mock.emitRuntimeMessage({ type: 'RESET_CIRCUIT', tabId: 99 })).toEqual({
      ok: false,
      error: 'tab crashed',
    });

    // Non-Error throw branch
    mock.setTabMessageHandler(async () => {
      throw 'raw-error';
    });
    expect(await mock.emitRuntimeMessage({ type: 'TRIGGER_SCAN', tabId: 99 })).toEqual({
      ok: false,
      error: 'Background error.',
    });

    // Entrypoint import smoke test
    await import('../../src/background/index');
  });
});
