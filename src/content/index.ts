import { AutoConfirmEngine } from '../core/engine';
import { CONFIG_STORAGE_KEY, sanitizeConfig } from '../shared/defaults';
import { sendRuntimeMessage } from '../shared/messaging';
import { loadConfig, saveConfig } from '../shared/storage';
import type { ExtensionConfig, RuntimeMessage } from '../shared/types';
import { TaskAutoHud } from './hud';
import { ElementPicker } from './picker';

export interface ContentRuntimeHandle {
  engine: AutoConfirmEngine;
  hud: TaskAutoHud;
  picker: ElementPicker;
  dispose: () => void;
}

export async function bootstrapContent(): Promise<ContentRuntimeHandle> {
  let currentConfig: ExtensionConfig = await loadConfig();

  const hud = new TaskAutoHud({
    onToggle: () => {
      void saveConfig({ enabled: !currentConfig.enabled }).then((updated) => {
        currentConfig = updated;
        engine.updateConfig(updated);
        hud.setVisible(updated.showHud);
      });
    },
    onStartPicker: () => {
      picker.start();
    },
    onResetCircuit: () => {
      engine.resetCircuit();
    },
    onSavePosition: (pos) => {
      void saveConfig({ hudPosition: pos }).then((updated) => {
        currentConfig = updated;
      });
    },
  });

  const engine = new AutoConfirmEngine(currentConfig, {
    onAudit: (entry) => {
      hud.showAuditToast(entry);
      void sendRuntimeMessage({ type: 'APPEND_AUDIT', entry });
    },
    onStatusChange: (snapshot) => {
      hud.updateStatus(snapshot);
      void sendRuntimeMessage({
        type: 'REPORT_TAB_STATUS',
        status: {
          url: snapshot.url,
          threadId: snapshot.threadId,
          active: snapshot.enabled,
          inScope: snapshot.inScope,
          snoozed: snapshot.snoozed,
          circuitTripped: snapshot.circuitTripped,
          sessionConfirmed: snapshot.sessionConfirmed,
          sessionBlocked: snapshot.sessionBlocked,
          lastEventAt: snapshot.lastEventAt,
        },
      });
    },
  });

  const picker = new ElementPicker({
    onPicked: (rule) => {
      const nextRules = [...currentConfig.rules, rule];
      void saveConfig({ rules: nextRules }).then((updated) => {
        currentConfig = updated;
        engine.updateConfig(updated);
      });
    },
  });

  hud.mount(currentConfig.showHud, currentConfig.hudPosition);
  hud.updateStatus(engine.getSnapshot());
  engine.start();

  const storageListener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if ((areaName === 'sync' || areaName === 'local') && changes[CONFIG_STORAGE_KEY]) {
      currentConfig = sanitizeConfig(changes[CONFIG_STORAGE_KEY].newValue);
      engine.updateConfig(currentConfig);
      hud.setVisible(currentConfig.showHud);
      hud.applyPosition(currentConfig.hudPosition);
      hud.updateStatus(engine.getSnapshot());
    }
  };

  const messageListener = (
    message: RuntimeMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
  ): boolean => {
    switch (message.type) {
      case 'START_PICKER':
        picker.start();
        sendResponse({ ok: true, data: { active: true } });
        return false;
      case 'CANCEL_PICKER':
        picker.cancel();
        sendResponse({ ok: true, data: { active: false } });
        return false;
      case 'RESET_CIRCUIT':
        engine.resetCircuit();
        sendResponse({ ok: true, data: engine.getSnapshot() });
        return false;
      case 'TRIGGER_SCAN':
        sendResponse({ ok: true, data: engine.scanNow() });
        return false;
      case 'GET_TAB_STATUS':
        sendResponse({ ok: true, data: engine.getSnapshot() });
        return false;
      default:
        return false;
    }
  };

  chrome.storage.onChanged.addListener(storageListener);
  chrome.runtime.onMessage.addListener(messageListener);

  return {
    engine,
    hud,
    picker,
    dispose: () => {
      engine.stop();
      picker.stop();
      hud.unmount();
      chrome.storage.onChanged.removeListener(storageListener);
      chrome.runtime.onMessage.removeListener(messageListener);
    },
  };
}

export const autoBootstrapPromise =
  typeof chrome !== 'undefined' && chrome.runtime && chrome.storage
    ? bootstrapContent()
    : null;
