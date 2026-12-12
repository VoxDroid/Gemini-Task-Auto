import { getExtensionApi } from './browser-api';
import {
  AUDIT_STORAGE_KEY,
  CONFIG_STORAGE_KEY,
  MAX_AUDIT_ENTRIES,
  createDefaultConfig,
  sanitizeAuditLog,
  sanitizeConfig,
} from './defaults';
import type { AuditEntry, BackupPayload, ExtensionConfig } from './types';

export interface StorageAreaLike {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface StorageProvider {
  sync: StorageAreaLike;
  local: StorageAreaLike;
}

function getProvider(provider?: StorageProvider): StorageProvider {
  if (provider) return provider;
  const api = getExtensionApi();
  return {
    sync: api.storage.sync,
    local: api.storage.local,
  };
}

export async function loadConfig(provider?: StorageProvider): Promise<ExtensionConfig> {
  const areas = getProvider(provider);
  try {
    const res = await areas.sync.get(CONFIG_STORAGE_KEY);
    if (res && CONFIG_STORAGE_KEY in res && res[CONFIG_STORAGE_KEY] !== undefined) {
      return sanitizeConfig(res[CONFIG_STORAGE_KEY]);
    }
  } catch {
    // Fall back to local storage if sync is unavailable or fails
  }

  try {
    const localRes = await areas.local.get(CONFIG_STORAGE_KEY);
    if (localRes && CONFIG_STORAGE_KEY in localRes && localRes[CONFIG_STORAGE_KEY] !== undefined) {
      return sanitizeConfig(localRes[CONFIG_STORAGE_KEY]);
    }
  } catch {
    // Fall back to defaults cleanly
  }

  return createDefaultConfig();
}

export async function replaceConfig(
  next: unknown,
  provider?: StorageProvider,
): Promise<ExtensionConfig> {
  const areas = getProvider(provider);
  const sanitized = sanitizeConfig(next);
  try {
    await areas.sync.set({ [CONFIG_STORAGE_KEY]: sanitized });
  } catch {
    // Best-effort sync write; always mirror to local
  }
  await areas.local.set({ [CONFIG_STORAGE_KEY]: sanitized });
  return sanitized;
}

export async function saveConfig(
  patch: Partial<ExtensionConfig>,
  provider?: StorageProvider,
): Promise<ExtensionConfig> {
  const current = await loadConfig(provider);
  return replaceConfig({ ...current, ...patch }, provider);
}

export async function loadAuditLog(provider?: StorageProvider): Promise<AuditEntry[]> {
  const areas = getProvider(provider);
  try {
    const res = await areas.local.get(AUDIT_STORAGE_KEY);
    return sanitizeAuditLog(res?.[AUDIT_STORAGE_KEY]);
  } catch {
    return [];
  }
}

export async function appendAuditEntry(
  entry: AuditEntry,
  provider?: StorageProvider,
): Promise<AuditEntry[]> {
  const areas = getProvider(provider);
  const current = await loadAuditLog(areas);
  const merged = sanitizeAuditLog([entry, ...current]).slice(0, MAX_AUDIT_ENTRIES);
  await areas.local.set({ [AUDIT_STORAGE_KEY]: merged });
  return merged;
}

export async function clearAuditLog(provider?: StorageProvider): Promise<void> {
  const areas = getProvider(provider);
  await areas.local.set({ [AUDIT_STORAGE_KEY]: [] });
}

export async function exportBackup(
  provider?: StorageProvider,
  now: number = Date.now(),
): Promise<BackupPayload> {
  const config = await loadConfig(provider);
  return {
    version: 1,
    exportedAt: now,
    config,
  };
}

export async function importBackup(
  json: string,
  provider?: StorageProvider,
): Promise<{ ok: true; config: ExtensionConfig } | { ok: false; error: string }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Invalid JSON backup payload.' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup payload must be an object.' };
  }

  const record = parsed as Record<string, unknown>;
  if (record.version !== 1 || typeof record.config !== 'object' || record.config === null) {
    return { ok: false, error: 'Unsupported backup schema or missing config block.' };
  }

  const config = await replaceConfig(record.config, provider);
  return { ok: true, config };
}
