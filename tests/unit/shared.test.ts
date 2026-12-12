import { describe, expect, it, vi } from 'vitest';
import { getExtensionApi, hasExtensionRuntime } from '../../src/shared/browser-api';
import {
  AUDIT_STORAGE_KEY,
  CONFIG_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  MAX_AUDIT_ENTRIES,
  clampInteger,
  createDefaultConfig,
  isSafeRegexPattern,
  sanitizeAuditLog,
  sanitizeConfig,
} from '../../src/shared/defaults';
import { sendRuntimeMessage, sendTabMessage } from '../../src/shared/messaging';
import {
  extractThreadId,
  isGeminiUrl,
  isSnoozed,
  isUrlInScope,
  normalizeThreadInput,
} from '../../src/shared/scope';
import {
  appendAuditEntry,
  clearAuditLog,
  exportBackup,
  importBackup,
  loadAuditLog,
  loadConfig,
  replaceConfig,
  saveConfig,
} from '../../src/shared/storage';
import { createChromeMock } from '../helpers/chrome-mock';

describe('shared/defaults', () => {
  it('validates safe and unsafe regex patterns', () => {
    expect(isSafeRegexPattern('Allow')).toBe(true);
    expect(isSafeRegexPattern('')).toBe(false);
    expect(isSafeRegexPattern('   ')).toBe(false);
    expect(isSafeRegexPattern('a'.repeat(121))).toBe(false);
    expect(isSafeRegexPattern('(a+)+')).toBe(false);
    expect(isSafeRegexPattern('([a-z]+)*')).toBe(false);
    expect(isSafeRegexPattern('[invalid')).toBe(false);
    expect(isSafeRegexPattern(null as unknown as string)).toBe(false);
  });

  it('clamps integers and falls back on non-finite values', () => {
    expect(clampInteger(NaN, 80, 0, 3000)).toBe(80);
    expect(clampInteger(Infinity, 80, 0, 3000)).toBe(80);
    expect(clampInteger(-5, 80, 0, 3000)).toBe(0);
    expect(clampInteger(9999, 80, 0, 3000)).toBe(3000);
    expect(clampInteger(125.6, 80, 0, 3000)).toBe(126);
  });

  it('sanitizes malformed configs, strips invalid rules, deduplicates lists', () => {
    const fallback = sanitizeConfig('not-an-object');
    expect(fallback.enabled).toBe(true);
    expect(fallback.rules.length).toBeGreaterThan(0);

    const dirty = sanitizeConfig({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      enabled: false,
      dryRun: true,
      strictContext: false,
      showHud: false,
      hudPosition: { x: 40.2, y: -5 },
      scopeMode: 'pinned',
      pinnedThreads: ['  ABC1234 ', 'abc1234', 42, ''],
      confirmDelayMs: 5000,
      cooldownMs: 10,
      burstLimit: 99,
      burstWindowMs: 200,
      snoozeUntil: 999999.4,
      safetyGuardEnabled: false,
      dangerKeywords: ['Delete', 'delete', ' ', 12],
      rules: [
        null,
        { id: 123, name: 456, mode: 'exact', pattern: 789 },
        { id: '', name: 'Bad', mode: 'exact', pattern: 'x' },
        { id: 'r-bad-mode', name: 'BadMode', mode: 'weird', pattern: 'x' },
        { id: 'r-redos', name: 'ReDoS', mode: 'regex', pattern: '(a+)+' },
        {
          id: 'r1',
          name: 'Custom',
          enabled: true,
          mode: 'contains',
          pattern: 'Proceed',
          requireContext: false,
          builtIn: false,
        },
        {
          id: 'r1',
          name: 'Duplicate',
          enabled: true,
          mode: 'exact',
          pattern: 'Dup',
        },
      ],
    });

    expect(dirty.enabled).toBe(false);
    expect(dirty.dryRun).toBe(true);
    expect(dirty.strictContext).toBe(false);
    expect(dirty.showHud).toBe(false);
    expect(dirty.hudPosition).toEqual({ x: 40, y: 0 });
    expect(dirty.scopeMode).toBe('pinned');
    expect(dirty.pinnedThreads).toEqual(['abc1234']);
    expect(dirty.confirmDelayMs).toBe(3000);
    expect(dirty.cooldownMs).toBe(200);
    expect(dirty.burstLimit).toBe(50);
    expect(dirty.burstWindowMs).toBe(1000);
    expect(dirty.snoozeUntil).toBe(999999);
    expect(dirty.safetyGuardEnabled).toBe(false);
    expect(dirty.dangerKeywords).toEqual(['Delete']);
    expect(dirty.rules).toHaveLength(1);
    expect(dirty.rules[0]?.id).toBe('r1');
    expect(dirty.rules[0]?.requireContext).toBe(false);

    const badHud = sanitizeConfig({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      hudPosition: { x: 'nan', y: 10 },
      dangerKeywords: 'invalid',
      rules: [{ id: 'r2', name: 'DefaultCtx', mode: 'exact', pattern: 'OK' }],
    });
    expect(badHud.hudPosition).toBeNull();
    expect(badHud.rules[0]?.requireContext).toBe(true);

    const badHudY = sanitizeConfig({ hudPosition: { x: 10, y: NaN }, snoozeUntil: -10 });
    expect(badHudY.hudPosition).toBeNull();
    expect(badHudY.snoozeUntil).toBeNull();

    // Schema v1 -> v2 migration resets legacy safety/strict defaults while keeping custom rules
    const migrated = sanitizeConfig({
      schemaVersion: 1,
      enabled: false,
      strictContext: true,
      safetyGuardEnabled: true,
      confirmDelayMs: 80,
      cooldownMs: 1500,
      burstLimit: 10,
      rules: [
        {
          id: 'rule-allow',
          name: 'Legacy BuiltIn',
          enabled: false,
          mode: 'exact',
          pattern: 'Allow',
          requireContext: true,
          builtIn: true,
        },
        {
          id: 'custom-user-rule',
          name: 'Custom User Rule',
          enabled: true,
          mode: 'contains',
          pattern: 'Proceed',
          requireContext: false,
          builtIn: false,
        },
      ],
    });
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.enabled).toBe(false);
    expect(migrated.strictContext).toBe(false);
    expect(migrated.safetyGuardEnabled).toBe(false);
    expect(migrated.confirmDelayMs).toBe(40);
    expect(migrated.cooldownMs).toBe(300);
    expect(migrated.burstLimit).toBe(30);
    expect(migrated.rules.some((r) => r.id === 'custom-user-rule')).toBe(true);
    expect(migrated.rules.find((r) => r.id === 'rule-allow')?.enabled).toBe(true);
  });

  it('sanitizes audit logs and enforces entry limit', () => {
    expect(sanitizeAuditLog(null)).toEqual([]);
    const list = Array.from({ length: MAX_AUDIT_ENTRIES + 5 }, (_, i) => ({
      id: `id-${i}`,
      timestamp: i === 0 ? NaN : 1000 + i,
      threadId: i === 0 ? '' : '2d1fa03f3ac8dfdf',
      url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf',
      ruleId: 'rule-allow',
      ruleName: 'Allow Action',
      buttonText: 'Allow',
      outcome: 'confirmed',
      reason: 'ok',
      contextSnippet: 'snippet',
    }));
    const cleaned = sanitizeAuditLog([
      'bad',
      { id: 99, outcome: 'confirmed' },
      { id: '', outcome: 'confirmed' },
      { id: 'bad-outcome', outcome: 'unknown' },
      ...list,
    ]);
    expect(cleaned).toHaveLength(MAX_AUDIT_ENTRIES);
    expect(cleaned[0]?.timestamp).toBe(0);
    expect(cleaned[0]?.threadId).toBeNull();

    const sparse = sanitizeAuditLog([
      { id: 'only-req', outcome: 'dry_run' },
    ]);
    expect(sparse[0]).toMatchObject({
      id: 'only-req',
      url: '',
      ruleId: '',
      ruleName: '',
      buttonText: '',
      reason: '',
      contextSnippet: '',
    });
  });
});

describe('shared/scope', () => {
  it('identifies Gemini URLs, extracts thread IDs, and evaluates scope/snooze', () => {
    expect(isGeminiUrl('https://gemini.google.com/app/2d1fa03f3ac8dfdf')).toBe(true);
    expect(isGeminiUrl('https://example.com/app/2d1fa03f3ac8dfdf')).toBe(false);
    expect(isGeminiUrl('not a url')).toBe(false);

    expect(extractThreadId('https://gemini.google.com/app/2d1fa03f3ac8dfdf?hl=en#top')).toBe(
      '2d1fa03f3ac8dfdf',
    );
    expect(extractThreadId('https://gemini.google.com/u/1/app/Thread_99')).toBe('thread_99');
    expect(extractThreadId('https://gemini.google.com/app')).toBeNull();
    expect(extractThreadId('https://evil.example/app/2d1fa03f3ac8dfdf')).toBeNull();
    expect(extractThreadId('invalid')).toBeNull();

    expect(normalizeThreadInput(' https://gemini.google.com/app/2d1fa03f3ac8dfdf ')).toBe(
      '2d1fa03f3ac8dfdf',
    );
    expect(normalizeThreadInput('/AbCd1234/')).toBe('abcd1234');
    expect(normalizeThreadInput('   ')).toBeNull();
    expect(normalizeThreadInput('bad id!')).toBeNull();

    expect(
      isUrlInScope('https://gemini.google.com/app', { scopeMode: 'all', pinnedThreads: [] }),
    ).toBe(true);
    expect(
      isUrlInScope('https://other.com/app/1234', { scopeMode: 'all', pinnedThreads: [] }),
    ).toBe(false);
    expect(
      isUrlInScope('https://gemini.google.com/app', {
        scopeMode: 'pinned',
        pinnedThreads: ['2d1fa03f3ac8dfdf'],
      }),
    ).toBe(false);
    expect(
      isUrlInScope('https://gemini.google.com/app/2d1fa03f3ac8dfdf', {
        scopeMode: 'pinned',
        pinnedThreads: ['2d1fa03f3ac8dfdf'],
      }),
    ).toBe(true);

    expect(isSnoozed({ snoozeUntil: null }, 1000)).toBe(false);
    expect(isSnoozed({ snoozeUntil: 900 }, 1000)).toBe(false);
    expect(isSnoozed({ snoozeUntil: 2000 }, 1000)).toBe(true);
  });
});

describe('shared/storage & messaging', () => {
  it('loads, saves, falls back on sync failure, and handles backup/audit', async () => {
    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;

    const initial = await loadConfig();
    expect(initial).toEqual(createDefaultConfig());

    const updated = await saveConfig({ dryRun: true }, mock.chrome.storage);
    expect(updated.dryRun).toBe(true);
    expect(mock.syncData[CONFIG_STORAGE_KEY]).toBeDefined();

    mock.setFailSyncGet(true);
    mock.setFailSyncSet(true);
    const localFallback = await replaceConfig({ enabled: false }, mock.chrome.storage);
    expect(localFallback.enabled).toBe(false);
    expect((await loadConfig(mock.chrome.storage)).enabled).toBe(false);

    mock.setFailLocalGet(true);
    expect((await loadConfig(mock.chrome.storage)).enabled).toBe(true);
    expect(await loadAuditLog(mock.chrome.storage)).toEqual([]);

    mock.setFailLocalGet(false);
    await appendAuditEntry(
      {
        id: 'e1',
        timestamp: 100,
        threadId: '2d1fa03f3ac8dfdf',
        url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf',
        ruleId: 'rule-allow',
        ruleName: 'Allow Action',
        buttonText: 'Allow',
        outcome: 'confirmed',
        reason: 'ok',
        contextSnippet: 'context',
      },
      mock.chrome.storage,
    );
    expect((mock.localData[AUDIT_STORAGE_KEY] as unknown[]).length).toBe(1);
    expect(await loadAuditLog(mock.chrome.storage)).toHaveLength(1);

    const backup = await exportBackup(mock.chrome.storage, 5000);
    expect(backup.version).toBe(1);
    expect(backup.exportedAt).toBe(5000);

    expect(await importBackup('{bad json', mock.chrome.storage)).toEqual({
      ok: false,
      error: 'Invalid JSON backup payload.',
    });
    expect(await importBackup('[]', mock.chrome.storage)).toEqual({
      ok: false,
      error: 'Backup payload must be an object.',
    });
    expect(await importBackup('{"version":2}', mock.chrome.storage)).toEqual({
      ok: false,
      error: 'Unsupported backup schema or missing config block.',
    });

    const imported = await importBackup(
      JSON.stringify({
        version: 1,
        exportedAt: 1,
        config: {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          enabled: true,
          confirmDelayMs: 120,
        },
      }),
      mock.chrome.storage,
    );
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.config.confirmDelayMs).toBe(120);
    }

    await clearAuditLog(mock.chrome.storage);
    expect(await loadAuditLog(mock.chrome.storage)).toEqual([]);
  });

  it('handles runtime and tab messaging success, invalid response, and thrown errors', async () => {
    const goodRuntime = {
      sendMessage: vi.fn(async () => ({ ok: true, data: 42 })),
    };
    expect(await sendRuntimeMessage({ type: 'GET_CONFIG' }, goodRuntime)).toEqual({
      ok: true,
      data: 42,
    });

    const badRuntime = {
      sendMessage: vi.fn(async () => undefined),
    };
    expect(await sendRuntimeMessage({ type: 'GET_CONFIG' }, badRuntime)).toEqual({
      ok: false,
      error: 'No valid response from extension runtime.',
    });

    const throwRuntime = {
      sendMessage: vi.fn(async () => {
        throw new Error('disconnected');
      }),
    };
    expect(await sendRuntimeMessage({ type: 'GET_CONFIG' }, throwRuntime)).toEqual({
      ok: false,
      error: 'disconnected',
    });

    const throwNonErrorRuntime = {
      sendMessage: vi.fn(async () => {
        throw 'boom';
      }),
    };
    expect(await sendRuntimeMessage({ type: 'GET_CONFIG' }, throwNonErrorRuntime)).toEqual({
      ok: false,
      error: 'Runtime message failed.',
    });

    const goodTabs = { sendMessage: vi.fn(async () => ({ ok: true, data: 'ok' })) };
    expect(await sendTabMessage(1, { type: 'TRIGGER_SCAN' }, goodTabs)).toEqual({
      ok: true,
      data: 'ok',
    });

    const badTabs = { sendMessage: vi.fn(async () => ({ nope: true })) };
    expect(await sendTabMessage(1, { type: 'TRIGGER_SCAN' }, badTabs)).toEqual({
      ok: false,
      error: 'No valid response from content script.',
    });

    const throwTabs = {
      sendMessage: vi.fn(async () => {
        throw new Error('no tab');
      }),
    };
    expect(await sendTabMessage(1, { type: 'TRIGGER_SCAN' }, throwTabs)).toEqual({
      ok: false,
      error: 'no tab',
    });

    const throwNonErrorTabs = {
      sendMessage: vi.fn(async () => {
        throw 123;
      }),
    };
    expect(await sendTabMessage(1, { type: 'TRIGGER_SCAN' }, throwNonErrorTabs)).toEqual({
      ok: false,
      error: 'Tab message failed.',
    });
  });

  it('resolves browser namespace on Firefox/Safari and falls back to chrome on Chromium', () => {
    const g = globalThis as Record<string, unknown>;
    const prevChrome = g.chrome;
    const prevBrowser = g.browser;
    try {
      const chromeMock = createChromeMock().chrome;
      const browserMock = createChromeMock().chrome;

      delete g.browser;
      delete g.chrome;
      expect(hasExtensionRuntime()).toBe(false);
      expect(getExtensionApi()).toBeUndefined();

      g.chrome = chromeMock;
      expect(hasExtensionRuntime()).toBe(true);
      expect(getExtensionApi()).toBe(chromeMock);

      g.browser = browserMock;
      expect(hasExtensionRuntime()).toBe(true);
      expect(getExtensionApi()).toBe(browserMock);
    } finally {
      g.chrome = prevChrome;
      if (prevBrowser === undefined) {
        delete g.browser;
      } else {
        g.browser = prevBrowser;
      }
    }
  });
});
