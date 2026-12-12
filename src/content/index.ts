import { AutoConfirmEngine } from '../core/engine';
import { getExtensionApi, hasExtensionRuntime } from '../shared/browser-api';
import { CONFIG_STORAGE_KEY, sanitizeConfig } from '../shared/defaults';
import { sendRuntimeMessage } from '../shared/messaging';
import { loadConfig, saveConfig } from '../shared/storage';
import type { ExtensionConfig, RuntimeMessage } from '../shared/types';
import { TaskAutoHud } from './hud';

export interface ContentRuntimeHandle {
  engine: AutoConfirmEngine;
  hud: TaskAutoHud | null;
  dispose: () => void;
}

export async function bootstrapContent(): Promise<ContentRuntimeHandle> {
  let currentConfig: ExtensionConfig = await loadConfig();
  const isTopFrame = window === window.top;

  const hud = isTopFrame
    ? new TaskAutoHud({
        onToggle: () => {
          void saveConfig({ enabled: !currentConfig.enabled }).then((updated) => {
            currentConfig = updated;
            engine.updateConfig(updated);
            hud?.setVisible(updated.showHud);
          });
        },
        onResetCircuit: () => {
          engine.resetCircuit();
        },
        onSavePosition: (pos) => {
          void saveConfig({ hudPosition: pos }).then((updated) => {
            currentConfig = updated;
          });
        },
      })
    : null;

  const engine = new AutoConfirmEngine(currentConfig, {
    onAudit: (entry) => {
      hud?.showAuditToast(entry);
      void sendRuntimeMessage({ type: 'APPEND_AUDIT', entry });
    },
    onStatusChange: (snapshot) => {
      hud?.updateStatus(snapshot);
      if (isTopFrame) {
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
      }
    },
  });

  if (hud) {
    hud.mount(currentConfig.showHud, currentConfig.hudPosition);
    hud.updateStatus(engine.getSnapshot());
  }
  engine.start();

  const storageListener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if ((areaName === 'sync' || areaName === 'local') && changes[CONFIG_STORAGE_KEY]) {
      currentConfig = sanitizeConfig(changes[CONFIG_STORAGE_KEY].newValue);
      engine.updateConfig(currentConfig);
      if (hud) {
        hud.setVisible(currentConfig.showHud);
        hud.applyPosition(currentConfig.hudPosition, true);
        hud.updateStatus(engine.getSnapshot());
      }
    }
  };

  const messageListener = (
    message: RuntimeMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
  ): boolean => {
    switch (message.type) {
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

  const api = getExtensionApi();
  api.storage.onChanged.addListener(storageListener);
  api.runtime.onMessage.addListener(messageListener);

  return {
    engine,
    hud,
    dispose: () => {
      engine.stop();
      hud?.unmount();
      api.storage.onChanged.removeListener(storageListener);
      api.runtime.onMessage.removeListener(messageListener);
    },
  };
}

export const autoBootstrapPromise = hasExtensionRuntime() ? bootstrapContent() : null;
