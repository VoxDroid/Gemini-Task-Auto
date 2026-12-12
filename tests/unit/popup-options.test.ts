import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BackgroundController } from '../../src/background/controller';
import { OptionsController, createBrowserOptionsDeps } from '../../src/options/options-controller';
import { PopupController, createBrowserPopupDeps } from '../../src/popup/popup-controller';
import { createChromeMock } from '../helpers/chrome-mock';

describe('popup/popup-controller & popup/index', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders telemetry, toggles master switch, pins thread, snoozes, resets circuit, and launches picker', async () => {
    const html = readFileSync(resolve('public/popup.html'), 'utf8');
    document.documentElement.innerHTML = html;

    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;
    const bg = new BackgroundController(mock.chrome);
    bg.init();

    await bg.handleMessage(
      {
        type: 'REPORT_TAB_STATUS',
        status: {
          url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf',
          threadId: '2d1fa03f3ac8dfdf',
          active: true,
          inScope: true,
          snoozed: false,
          circuitTripped: true,
          sessionConfirmed: 4,
          sessionBlocked: 1,
          lastEventAt: 1234,
        },
      },
      { tab: { id: 7 } as chrome.tabs.Tab },
    );

    await bg.handleMessage({
      type: 'APPEND_AUDIT',
      entry: {
        id: 'e1',
        timestamp: 1234,
        threadId: '2d1fa03f3ac8dfdf',
        url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf',
        ruleId: 'rule-allow',
        ruleName: 'Allow Action',
        buttonText: 'Allow',
        outcome: 'confirmed',
        reason: 'ok',
        contextSnippet: 'ctx',
      },
    });

    mock.setTabMessageHandler(async () => ({ ok: true, data: {} }));
    const openOptsSpy = vi.fn();

    const popup = new PopupController({
      ...createBrowserPopupDeps(),
      openOptionsPage: openOptsSpy,
    });

    await popup.init();

    expect(document.getElementById('status-text')?.textContent).toBe('TRIPPED');
    expect(document.getElementById('confirmed-count')?.textContent).toBe('4');
    expect(document.getElementById('blocked-count')?.textContent).toBe('1');
    expect(document.getElementById('thread-id')?.textContent).toBe('2d1fa03f3ac8dfdf');
    expect(document.getElementById('recent-list')?.textContent).toContain('Allow');

    // Reset circuit
    document.getElementById('reset-circuit-btn')?.click();
    await vi.waitFor(() => {
      expect(document.getElementById('status-text')?.textContent).toBe('ARMED');
    });

    // Toggle off and on
    document.getElementById('master-toggle')?.click();
    await vi.waitFor(() => {
      expect(document.getElementById('status-text')?.textContent).toBe('OFF');
    });
    document.getElementById('master-toggle')?.click();
    await vi.waitFor(() => {
      expect(document.getElementById('status-text')?.textContent).toBe('ARMED');
    });

    // Pin thread & switch back to all
    document.getElementById('pin-thread-btn')?.click();
    await vi.waitFor(() => {
      expect(document.getElementById('pin-thread-btn')?.textContent).toBe('Pinned');
    });
    document.getElementById('pin-thread-btn')?.click(); // already pinned branch
    document.getElementById('scope-all-btn')?.click();
    await vi.waitFor(() => {
      expect(document.getElementById('scope-all-btn')?.classList.contains('active')).toBe(true);
    });

    // Checkboxes
    const safety = document.getElementById('safety-toggle') as HTMLInputElement;
    safety.checked = true;
    safety.dispatchEvent(new Event('change'));

    const dryRun = document.getElementById('dryrun-toggle') as HTMLInputElement;
    dryRun.checked = true;
    dryRun.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(document.getElementById('status-text')?.textContent).toBe('DRY RUN');
    });

    const hudToggle = document.getElementById('hud-toggle') as HTMLInputElement;
    hudToggle.checked = false;
    hudToggle.dispatchEvent(new Event('change'));
    document.getElementById('reset-hud-btn')?.click();
    await Promise.resolve();

    // Snooze 5m, 15m, clear
    document.getElementById('snooze-5m')?.click();
    await vi.waitFor(() => {
      expect(document.getElementById('status-text')?.textContent).toBe('SNOOZED');
    });
    document.getElementById('snooze-15m')?.click();
    document.getElementById('snooze-clear')?.click();
    await vi.waitFor(() => {
      expect(document.getElementById('snooze-clear')?.classList.contains('hidden')).toBe(true);
    });

    // Scan Now & Options button
    const scanSpy = vi.fn(async () => ({ ok: true, data: [] }));
    mock.setTabMessageHandler(scanSpy);
    document.getElementById('scan-btn')?.click();
    await vi.waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));

    document.getElementById('options-btn')?.click();
    expect(openOptsSpy).toHaveBeenCalledTimes(1);

    // Cover createBrowserPopupDeps openOptionsPage & no-active-tab fallback
    const rawDeps = createBrowserPopupDeps();
    rawDeps.openOptionsPage();
    mock.activeTabs.length = 0;
    expect(await rawDeps.queryActiveTab()).toBeNull();

    await popup.refresh();
    expect(document.getElementById('thread-id')?.textContent).toBe('No thread');

    // Empty audit feed & buttonText fallback to ruleName + error responses
    await bg.handleMessage({ type: 'CLEAR_AUDIT_LOG' });
    await popup.refresh();
    expect(document.getElementById('recent-list')?.textContent).toContain('No confirmation events');

    await bg.handleMessage({
      type: 'APPEND_AUDIT',
      entry: {
        id: 'e-empty-btn',
        timestamp: 2000,
        threadId: null,
        url: 'https://gemini.google.com/app',
        ruleId: 'r1',
        ruleName: 'Fallback Rule Name',
        buttonText: '',
        outcome: 'dry_run',
        reason: 'dry',
        contextSnippet: '',
      },
    });
    await popup.refresh();
    expect(document.getElementById('recent-list')?.textContent).toContain('Fallback Rule Name');

    // Failed runtime responses & missing config/activeTab guards on fresh DOM
    document.documentElement.innerHTML = html;
    const failingPopup = new PopupController({
      doc: document,
      sendMessage: async () => ({ ok: false, error: 'offline' }),
      queryActiveTab: async () => null,
      openOptionsPage: vi.fn(),
    });
    await failingPopup.init();
    document.getElementById('master-toggle')?.click();
    document.getElementById('scope-all-btn')?.click();
    document.getElementById('pin-thread-btn')?.click();
    document.getElementById('snooze-5m')?.click();
    document.getElementById('reset-circuit-btn')?.click();
    document.getElementById('scan-btn')?.click();
    await Promise.resolve();

    // ActiveTab present with failed RESET_CIRCUIT / TRIGGER_SCAN and ok RESET_CIRCUIT when tabStatus & config are null
    document.documentElement.innerHTML = html;
    let resetOk = false;
    const activeTabFailPopup = new PopupController({
      doc: document,
      sendMessage: async (msg) => {
        if (msg.type === 'RESET_CIRCUIT') {
          return (resetOk ? { ok: true, data: {} } : { ok: false, error: 'fail' }) as never;
        }
        return { ok: false, error: 'fail' } as never;
      },
      queryActiveTab: async () => ({ id: 9, url: 'https://gemini.google.com/app' } as chrome.tabs.Tab),
      openOptionsPage: vi.fn(),
    });
    await activeTabFailPopup.init();
    document.getElementById('reset-circuit-btn')?.click();
    document.getElementById('scan-btn')?.click();
    await Promise.resolve();
    resetOk = true;
    document.getElementById('reset-circuit-btn')?.click();
    await Promise.resolve();

    // Config loaded, tab status failed, activeTab has URL without threadId -> hits line 173 & line 125
    document.documentElement.innerHTML = html;
    const partialFailPopup = new PopupController({
      doc: document,
      sendMessage: async (msg) => {
        if (msg.type === 'GET_TAB_STATUS') return { ok: false, error: 'no tab' } as never;
        if (msg.type === 'GET_CONFIG') return { ok: true, data: (await bg.handleMessage(msg) as { data: unknown }).data } as never;
        return { ok: true, data: [] } as never;
      },
      queryActiveTab: async () => ({ id: 9, url: 'https://gemini.google.com/app' } as chrome.tabs.Tab),
      openOptionsPage: vi.fn(),
    });
    await partialFailPopup.init();
    const pinBtn = document.getElementById('pin-thread-btn') as HTMLButtonElement;
    pinBtn.disabled = false;
    pinBtn.click();
    await Promise.resolve();

    await import('../../src/popup/index');
  });
});

describe('options/options-controller & options/index', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('manages rules, pinned threads, safety settings, audit ledger, and backup import/export', async () => {
    const html = readFileSync(resolve('public/options.html'), 'utf8');
    document.documentElement.innerHTML = html;

    const mock = createChromeMock();
    (globalThis as Record<string, unknown>).chrome = mock.chrome;
    const bg = new BackgroundController(mock.chrome);
    bg.init();

    await bg.handleMessage({
      type: 'APPEND_AUDIT',
      entry: {
        id: 'e1',
        timestamp: 1000,
        threadId: '2d1fa03f3ac8dfdf',
        url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf',
        ruleId: 'rule-allow',
        ruleName: 'Allow Action',
        buttonText: 'Allow',
        outcome: 'confirmed',
        reason: 'Confirmed',
        contextSnippet: 'ctx',
      },
    });
    await bg.handleMessage({
      type: 'APPEND_AUDIT',
      entry: {
        id: 'e2',
        timestamp: 2000,
        threadId: null,
        url: 'https://gemini.google.com/app',
        ruleId: '',
        ruleName: '',
        buttonText: '',
        outcome: 'blocked_safety',
        reason: 'Blocked',
        contextSnippet: 'ctx',
      },
    });

    const options = new OptionsController(createBrowserOptionsDeps());
    await options.init();

    // Toggle built-in rule
    const firstRuleToggle = document.querySelector('#rules-list input[type="checkbox"]') as HTMLInputElement;
    firstRuleToggle.checked = false;
    firstRuleToggle.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(document.getElementById('save-banner')?.textContent).toBe('Saved'));

    // Validation errors for add-rule
    const ruleForm = document.getElementById('add-rule-form') as HTMLFormElement;
    ruleForm.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(document.getElementById('save-banner')?.classList.contains('error')).toBe(true);

    (document.getElementById('rule-name') as HTMLInputElement).value = 'Bad Regex';
    (document.getElementById('rule-mode') as HTMLSelectElement).value = 'regex';
    (document.getElementById('rule-pattern') as HTMLInputElement).value = '(a+)+';
    ruleForm.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(document.getElementById('save-banner')?.textContent).toContain('Invalid');

    // Valid custom rule + delete
    (document.getElementById('rule-name') as HTMLInputElement).value = 'Accept Rule';
    (document.getElementById('rule-mode') as HTMLSelectElement).value = 'exact';
    (document.getElementById('rule-pattern') as HTMLInputElement).value = 'Accept';
    ruleForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(document.getElementById('save-banner')?.textContent).toBe('Rule added'));

    const deleteRuleBtn = document.querySelector('#rules-list button') as HTMLButtonElement;
    deleteRuleBtn.click();
    await vi.waitFor(() => expect(document.getElementById('save-banner')?.textContent).toBe('Rule removed'));

    // Scope mode radios + pinned threads
    const pinnedRadio = document.querySelector('input[name="scopeMode"][value="pinned"]') as HTMLInputElement;
    pinnedRadio.checked = true;
    pinnedRadio.dispatchEvent(new Event('change'));
    const allRadio = document.querySelector('input[name="scopeMode"][value="all"]') as HTMLInputElement;
    allRadio.checked = true;
    allRadio.dispatchEvent(new Event('change'));

    const threadForm = document.getElementById('add-thread-form') as HTMLFormElement;
    (document.getElementById('thread-input') as HTMLInputElement).value = 'bad!';
    threadForm.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(document.getElementById('save-banner')?.textContent).toContain('valid Gemini thread');

    (document.getElementById('thread-input') as HTMLInputElement).value =
      'https://gemini.google.com/app/2d1fa03f3ac8dfdf';
    threadForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(document.getElementById('save-banner')?.textContent).toBe('Thread pinned'));

    // Duplicate pin + unpin
    (document.getElementById('thread-input') as HTMLInputElement).value = '2d1fa03f3ac8dfdf';
    threadForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(document.querySelectorAll('#pinned-threads-list li')).toHaveLength(1));

    (document.querySelector('#pinned-threads-list button') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.querySelectorAll('#pinned-threads-list li')).toHaveLength(0));

    // Save safety & timing
    (document.getElementById('delay-ms') as HTMLInputElement).value = '100';
    (document.getElementById('danger-keywords') as HTMLTextAreaElement).value = 'delete, revoke';
    document.getElementById('save-safety-btn')?.click();
    await vi.waitFor(() =>
      expect(document.getElementById('save-banner')?.textContent).toBe('Safety & timing updated'),
    );

    // Export & import backup
    document.getElementById('export-btn')?.click();
    await vi.waitFor(() => expect(document.getElementById('save-banner')?.textContent).toBe('Backup exported'));
    document.getElementById('import-btn')?.click();
    await vi.waitFor(() => expect(document.getElementById('save-banner')?.textContent).toBe('Backup imported'));

    (document.getElementById('backup-json') as HTMLTextAreaElement).value = '{bad';
    document.getElementById('import-btn')?.click();
    await vi.waitFor(() => expect(document.getElementById('save-banner')?.classList.contains('error')).toBe(true));

    // Audit filter & clear
    const filter = document.getElementById('audit-filter') as HTMLSelectElement;
    filter.value = 'confirmed';
    filter.dispatchEvent(new Event('change'));
    expect(document.querySelectorAll('#audit-tbody tr')).toHaveLength(1);

    document.getElementById('clear-audit-btn')?.click();
    await vi.waitFor(() => expect(document.querySelectorAll('#audit-tbody tr')).toHaveLength(0));

    // Error / failed runtime branches in OptionsController
    const allFailOptions = new OptionsController({
      doc: document,
      sendMessage: async () => ({ ok: false, error: 'backend failed' }),
    });
    await allFailOptions.init();

    const failingOptions = new OptionsController({
      doc: document,
      sendMessage: async (msg) =>
        msg.type === 'GET_AUDIT_LOG'
          ? ({ ok: true, data: [] } as never)
          : ({ ok: false, error: 'backend failed' } as never),
    });
    await failingOptions.init();
    ruleForm.dispatchEvent(new Event('submit', { cancelable: true }));
    threadForm.dispatchEvent(new Event('submit', { cancelable: true }));
    document.getElementById('save-safety-btn')?.click();
    document.getElementById('export-btn')?.click();
    document.getElementById('clear-audit-btn')?.click();
    await Promise.resolve();

    await import('../../src/options/index');
  });
});
