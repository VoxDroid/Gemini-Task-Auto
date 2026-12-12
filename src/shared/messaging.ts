import { getExtensionApi } from './browser-api';
import type { MessageResponse, RuntimeMessage } from './types';

export async function sendRuntimeMessage<T = unknown>(
  message: RuntimeMessage,
  runtime: Pick<typeof chrome.runtime, 'sendMessage'> = getExtensionApi().runtime,
): Promise<MessageResponse<T>> {
  try {
    const response = (await runtime.sendMessage(message)) as MessageResponse<T> | undefined;
    if (!response || typeof response.ok !== 'boolean') {
      return { ok: false, error: 'No valid response from extension runtime.' };
    }
    return response;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Runtime message failed.',
    };
  }
}

export async function sendTabMessage<T = unknown>(
  tabId: number,
  message: RuntimeMessage,
  tabsApi: Pick<typeof chrome.tabs, 'sendMessage'> = getExtensionApi().tabs,
): Promise<MessageResponse<T>> {
  try {
    const response = (await tabsApi.sendMessage(tabId, message)) as
      | MessageResponse<T>
      | undefined;
    if (!response || typeof response.ok !== 'boolean') {
      return { ok: false, error: 'No valid response from content script.' };
    }
    return response;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Tab message failed.',
    };
  }
}
