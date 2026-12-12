import { isSnoozed } from '../shared/scope';
import {
  appendAuditEntry,
  clearAuditLog,
  exportBackup,
  importBackup,
  loadAuditLog,
  loadConfig,
  saveConfig,
  type StorageProvider,
} from '../shared/storage';
import type { ExtensionConfig, MessageResponse, RuntimeMessage, TabRuntimeStatus } from '../shared/types';

export const SNOOZE_ALARM_NAME = 'gta-snooze-end';
export const TOGGLE_COMMAND_NAME = 'toggle-auto-confirm';

export interface ChromeApiSubset {
  storage: StorageProvider;
  runtime: {
    onInstalled: { addListener(cb: () => void): void };
    onMessage: {
      addListener(
        cb: (
          message: RuntimeMessage,
          sender: chrome.runtime.MessageSender,
          sendResponse: (response: MessageResponse) => void,
        ) => boolean,
      ): void;
    };
  };
  tabs: {
    query(queryInfo: chrome.tabs.QueryInfo): Promise<chrome.tabs.Tab[]>;
    sendMessage(tabId: number, message: RuntimeMessage): Promise<unknown>;
    onRemoved: { addListener(cb: (tabId: number) => void): void };
  };
  action: {
    setBadgeText(details: { text: string; tabId?: number }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string; tabId?: number }): Promise<void>;
    setTitle(details: { title: string; tabId?: number }): Promise<void>;
  };
  alarms: {
    create(name: string, alarmInfo: { when: number }): Promise<void> | void;
    clear(name: string): Promise<boolean> | void;
    onAlarm: { addListener(cb: (alarm: { name: string }) => void): void };
  };
  commands: {
    onCommand: { addListener(cb: (command: string) => void): void };
  };
}

export class BackgroundController {
  private api: ChromeApiSubset;
  private tabStatuses = new Map<number, TabRuntimeStatus>();

  constructor(api: ChromeApiSubset) {
    this.api = api;
  }

  init(): void {
    this.api.runtime.onInstalled.addListener(() => {
      void this.handleInstalled();
    });

    this.api.runtime.onMessage.addListener((message, sender, sendResponse) => {
      void this.handleMessage(message, sender).then(sendResponse);
      return true;
    });

    this.api.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === SNOOZE_ALARM_NAME) {
        void this.handleSnoozeExpired();
      }
    });

    this.api.commands.onCommand.addListener((command) => {
      if (command === TOGGLE_COMMAND_NAME) {
        void this.toggleGlobalEnabled();
      }
    });

    this.api.tabs.onRemoved.addListener((tabId) => {
      this.tabStatuses.delete(tabId);
    });
  }

  async handleInstalled(): Promise<ExtensionConfig> {
    const existing = await loadConfig(this.api.storage);
    const config = await saveConfig(existing, this.api.storage);
    await this.syncBadgeForConfig(config);
    return config;
  }

  async toggleGlobalEnabled(): Promise<ExtensionConfig> {
    const current = await loadConfig(this.api.storage);
    const updated = await saveConfig({ enabled: !current.enabled }, this.api.storage);
    await this.syncBadgeForConfig(updated);
    return updated;
  }

  async setSnooze(durationMs: number | null, now: number = Date.now()): Promise<ExtensionConfig> {
    if (durationMs === null || durationMs <= 0) {
      await this.api.alarms.clear(SNOOZE_ALARM_NAME);
      const updated = await saveConfig({ snoozeUntil: null }, this.api.storage);
      await this.syncBadgeForConfig(updated, now);
      return updated;
    }

    const snoozeUntil = now + durationMs;
    await this.api.alarms.create(SNOOZE_ALARM_NAME, { when: snoozeUntil });
    const updated = await saveConfig({ snoozeUntil }, this.api.storage);
    await this.syncBadgeForConfig(updated, now);
    return updated;
  }

  async handleSnoozeExpired(): Promise<ExtensionConfig> {
    const updated = await saveConfig({ snoozeUntil: null }, this.api.storage);
    await this.syncBadgeForConfig(updated);
    return updated;
  }

  getTrackedTabStatus(tabId: number): TabRuntimeStatus | null {
    return this.tabStatuses.get(tabId) ?? null;
  }

  async handleMessage(
    message: RuntimeMessage,
    sender: Pick<chrome.runtime.MessageSender, 'tab'> = {},
  ): Promise<MessageResponse> {
    try {
      switch (message.type) {
        case 'GET_CONFIG': {
          const config = await loadConfig(this.api.storage);
          return { ok: true, data: config };
        }
        case 'SET_CONFIG': {
          const config = await saveConfig(message.patch, this.api.storage);
          await this.syncBadgeForConfig(config);
          return { ok: true, data: config };
        }
        case 'TOGGLE_ENABLED': {
          const config = await this.toggleGlobalEnabled();
          return { ok: true, data: config };
        }
        case 'SET_SNOOZE': {
          const config = await this.setSnooze(message.durationMs);
          return { ok: true, data: config };
        }
        case 'GET_AUDIT_LOG': {
          const log = await loadAuditLog(this.api.storage);
          return { ok: true, data: log };
        }
        case 'CLEAR_AUDIT_LOG': {
          await clearAuditLog(this.api.storage);
          return { ok: true, data: [] };
        }
        case 'APPEND_AUDIT': {
          const log = await appendAuditEntry(message.entry, this.api.storage);
          return { ok: true, data: log };
        }
        case 'REPORT_TAB_STATUS': {
          const tabId = sender.tab?.id;
          if (typeof tabId !== 'number') {
            return { ok: false, error: 'Missing sender tab id.' };
          }
          const fullStatus: TabRuntimeStatus = {
            tabId,
            ...message.status,
          };
          this.tabStatuses.set(tabId, fullStatus);
          const config = await loadConfig(this.api.storage);
          await this.updateTabBadge(tabId, config, fullStatus);
          return { ok: true, data: fullStatus };
        }
        case 'GET_TAB_STATUS': {
          const targetTabId = message.tabId ?? (await this.resolveActiveTabId());
          if (targetTabId === null) {
            return { ok: false, error: 'No active tab available.' };
          }
          const tracked = this.tabStatuses.get(targetTabId) ?? null;
          return { ok: true, data: tracked };
        }
        case 'START_PICKER':
        case 'CANCEL_PICKER':
        case 'RESET_CIRCUIT':
        case 'TRIGGER_SCAN': {
          const targetTabId = message.tabId ?? (await this.resolveActiveTabId());
          if (targetTabId === null) {
            return { ok: false, error: 'No active tab available.' };
          }
          const res = (await this.api.tabs.sendMessage(targetTabId, message)) as
            | MessageResponse
            | undefined;
          return res && typeof res.ok === 'boolean'
            ? res
            : { ok: false, error: 'Tab did not respond.' };
        }
        case 'EXPORT_BACKUP': {
          const backup = await exportBackup(this.api.storage);
          return { ok: true, data: backup };
        }
        case 'IMPORT_BACKUP': {
          const imported = await importBackup(message.json, this.api.storage);
          if (!imported.ok) {
            return { ok: false, error: imported.error };
          }
          await this.syncBadgeForConfig(imported.config);
          return { ok: true, data: imported.config };
        }
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Background error.',
      };
    }
  }

  private async resolveActiveTabId(): Promise<number | null> {
    const tabs = await this.api.tabs.query({ active: true, currentWindow: true });
    const first = tabs[0];
    return typeof first?.id === 'number' ? first.id : null;
  }

  private async syncBadgeForConfig(
    config: ExtensionConfig,
    now: number = Date.now(),
  ): Promise<void> {
    const badge = this.computeBadge(config, null, now);
    await this.api.action.setBadgeText({ text: badge.text });
    await this.api.action.setBadgeBackgroundColor({ color: badge.color });
    await this.api.action.setTitle({ title: badge.title });

    for (const [tabId, status] of this.tabStatuses.entries()) {
      await this.updateTabBadge(tabId, config, status, now);
    }
  }

  private async updateTabBadge(
    tabId: number,
    config: ExtensionConfig,
    status: TabRuntimeStatus,
    now: number = Date.now(),
  ): Promise<void> {
    const badge = this.computeBadge(config, status, now);
    await this.api.action.setBadgeText({ text: badge.text, tabId });
    await this.api.action.setBadgeBackgroundColor({ color: badge.color, tabId });
    await this.api.action.setTitle({ title: badge.title, tabId });
  }

  private computeBadge(
    config: ExtensionConfig,
    status: TabRuntimeStatus | null,
    now: number,
  ): { text: string; color: string; title: string } {
    if (status?.circuitTripped) {
      return {
        text: '!',
        color: '#d9822b',
        title: 'Gemini-Task-Auto: Circuit breaker tripped',
      };
    }
    if (!config.enabled) {
      return {
        text: 'OFF',
        color: '#525866',
        title: 'Gemini-Task-Auto: Off',
      };
    }
    if (isSnoozed(config, now)) {
      return {
        text: 'ZZZ',
        color: '#d9822b',
        title: 'Gemini-Task-Auto: Snoozed',
      };
    }
    if (config.dryRun) {
      return {
        text: 'DRY',
        color: '#c89b54',
        title: 'Gemini-Task-Auto: Dry-run preview active',
      };
    }
    if (status && !status.inScope) {
      return {
        text: '-',
        color: '#525866',
        title: 'Gemini-Task-Auto: Thread out of scope',
      };
    }
    if (status && status.sessionConfirmed > 0) {
      return {
        text: String(status.sessionConfirmed),
        color: '#2fb36d',
        title: `Gemini-Task-Auto: Active (${status.sessionConfirmed} confirmed)`,
      };
    }
    return {
      text: 'ON',
      color: '#2fb36d',
      title: 'Gemini-Task-Auto: Armed',
    };
  }
}
