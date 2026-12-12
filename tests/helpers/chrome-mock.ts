import { vi } from 'vitest';
import type { ChromeApiSubset } from '../../src/background/controller';
import type { MessageResponse, RuntimeMessage } from '../../src/shared/types';

export interface ChromeMockController {
  chrome: ChromeApiSubset & {
    storage: ChromeApiSubset['storage'] & {
      onChanged: {
        addListener: (cb: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void) => void;
        removeListener: (cb: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void) => void;
        emit: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
      };
    };
    runtime: ChromeApiSubset['runtime'] & {
      onMessage: ChromeApiSubset['runtime']['onMessage'] & {
        removeListener: (cb: (
          msg: RuntimeMessage,
          sender: chrome.runtime.MessageSender,
          sendResponse: (res: MessageResponse) => void,
        ) => boolean) => void;
      };
      sendMessage: (msg: RuntimeMessage) => Promise<MessageResponse>;
      getURL: (path: string) => string;
      openOptionsPage: () => Promise<void>;
    };
  };
  syncData: Record<string, unknown>;
  localData: Record<string, unknown>;
  badgeCalls: Array<{ text?: string; color?: string; title?: string; tabId?: number }>;
  createdAlarms: Array<{ name: string; when: number }>;
  clearedAlarms: string[];
  activeTabs: chrome.tabs.Tab[];
  setFailSyncGet: (fail: boolean) => void;
  setFailSyncSet: (fail: boolean) => void;
  setFailLocalGet: (fail: boolean) => void;
  triggerInstalled: () => void;
  triggerAlarm: (name: string) => void;
  triggerCommand: (command: string) => void;
  triggerTabRemoved: (tabId: number) => void;
  emitRuntimeMessage: (msg: RuntimeMessage, sender?: chrome.runtime.MessageSender) => Promise<unknown>;
  setTabMessageHandler: (fn: (tabId: number, msg: RuntimeMessage) => Promise<unknown>) => void;
}

export function createChromeMock(): ChromeMockController {
  const syncData: Record<string, unknown> = {};
  const localData: Record<string, unknown> = {};
  const badgeCalls: Array<{ text?: string; color?: string; title?: string; tabId?: number }> = [];
  const createdAlarms: Array<{ name: string; when: number }> = [];
  const clearedAlarms: string[] = [];
  const activeTabs: chrome.tabs.Tab[] = [
    { id: 7, index: 0, windowId: 1, highlighted: true, active: true, pinned: false, incognito: false, selected: true, discarded: false, autoDiscardable: true, frozen: false, lastAccessed: 0, groupId: -1, url: 'https://gemini.google.com/app/2d1fa03f3ac8dfdf' },
  ];

  let failSyncGet = false;
  let failSyncSet = false;
  let failLocalGet = false;
  let tabMessageHandler: (tabId: number, msg: RuntimeMessage) => Promise<unknown> = async () => ({
    ok: true,
    data: {},
  });

  const installedListeners: Array<() => void> = [];
  const messageListeners: Array<
    (
      msg: RuntimeMessage,
      sender: chrome.runtime.MessageSender,
      sendResponse: (res: MessageResponse) => void,
    ) => boolean
  > = [];
  const storageListeners: Array<
    (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
  > = [];
  const alarmListeners: Array<(alarm: { name: string }) => void> = [];
  const commandListeners: Array<(command: string) => void> = [];
  const tabRemovedListeners: Array<(tabId: number) => void> = [];

  const emitStorageChange = (
    items: Record<string, unknown>,
    oldData: Record<string, unknown>,
    area: string,
  ): void => {
    const changes: Record<string, chrome.storage.StorageChange> = {};
    for (const [k, v] of Object.entries(items)) {
      changes[k] = { oldValue: oldData[k], newValue: v };
    }
    for (const cb of storageListeners) cb(changes, area);
  };

  const mockChrome: ChromeMockController['chrome'] = {
    storage: {
      sync: {
        get: async (keys) => {
          if (failSyncGet) throw new Error('sync get failed');
          const keyList = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const k of keyList) {
            if (k in syncData) out[k] = syncData[k];
          }
          return out;
        },
        set: async (items) => {
          if (failSyncSet) throw new Error('sync set failed');
          const snapshot = { ...syncData };
          Object.assign(syncData, items);
          emitStorageChange(items, snapshot, 'sync');
        },
      },
      local: {
        get: async (keys) => {
          if (failLocalGet) throw new Error('local get failed');
          const keyList = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const k of keyList) {
            if (k in localData) out[k] = localData[k];
          }
          return out;
        },
        set: async (items) => {
          const snapshot = { ...localData };
          Object.assign(localData, items);
          emitStorageChange(items, snapshot, 'local');
        },
      },
      onChanged: {
        addListener: (cb) => storageListeners.push(cb),
        removeListener: (cb) => {
          const idx = storageListeners.indexOf(cb);
          if (idx >= 0) storageListeners.splice(idx, 1);
        },
        emit: (changes, area) => {
          for (const cb of storageListeners) cb(changes, area);
        },
      },
    },
    runtime: {
      onInstalled: {
        addListener: (cb) => installedListeners.push(cb),
      },
      onMessage: {
        addListener: (cb) => messageListeners.push(cb),
        removeListener: (cb: (
          msg: RuntimeMessage,
          sender: chrome.runtime.MessageSender,
          sendResponse: (res: MessageResponse) => void,
        ) => boolean) => {
          const idx = messageListeners.indexOf(cb);
          if (idx >= 0) messageListeners.splice(idx, 1);
        },
      },
      sendMessage: vi.fn(async (msg: RuntimeMessage) => {
        const res = await controller.emitRuntimeMessage(msg, { tab: activeTabs[0] });
        return res as MessageResponse;
      }),
      getURL: (path: string) => `chrome-extension://gta-test/${path}`,
      openOptionsPage: vi.fn(async () => undefined),
    },
    tabs: {
      query: vi.fn(async () => activeTabs),
      sendMessage: vi.fn(async (tabId, msg) => tabMessageHandler(tabId, msg)),
      onRemoved: {
        addListener: (cb) => tabRemovedListeners.push(cb),
      },
    },
    action: {
      setBadgeText: vi.fn(async (details) => {
        badgeCalls.push({ text: details.text, tabId: details.tabId });
      }),
      setBadgeBackgroundColor: vi.fn(async (details) => {
        badgeCalls.push({ color: details.color, tabId: details.tabId });
      }),
      setTitle: vi.fn(async (details) => {
        badgeCalls.push({ title: details.title, tabId: details.tabId });
      }),
    },
    alarms: {
      create: vi.fn(async (name, info) => {
        createdAlarms.push({ name, when: info.when });
      }),
      clear: vi.fn(async (name) => {
        clearedAlarms.push(name);
        return true;
      }),
      onAlarm: {
        addListener: (cb) => alarmListeners.push(cb),
      },
    },
    commands: {
      onCommand: {
        addListener: (cb) => commandListeners.push(cb),
      },
    },
  };

  const controller: ChromeMockController = {
    chrome: mockChrome,
    syncData,
    localData,
    badgeCalls,
    createdAlarms,
    clearedAlarms,
    activeTabs,
    setFailSyncGet: (fail) => {
      failSyncGet = fail;
    },
    setFailSyncSet: (fail) => {
      failSyncSet = fail;
    },
    setFailLocalGet: (fail) => {
      failLocalGet = fail;
    },
    triggerInstalled: () => {
      for (const cb of installedListeners) cb();
    },
    triggerAlarm: (name) => {
      for (const cb of alarmListeners) cb({ name });
    },
    triggerCommand: (command) => {
      for (const cb of commandListeners) cb(command);
    },
    triggerTabRemoved: (tabId) => {
      for (const cb of tabRemovedListeners) cb(tabId);
    },
    emitRuntimeMessage: (msg, sender = {}) =>
      new Promise((resolve) => {
        if (messageListeners.length === 0) {
          resolve({ ok: false, error: 'No listeners' });
          return;
        }
        for (const cb of messageListeners) {
          cb(msg, sender, (res) => resolve(res));
        }
      }),
    setTabMessageHandler: (fn) => {
      tabMessageHandler = fn;
    },
  };

  return controller;
}
