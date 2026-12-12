import type { ExtensionConfig } from './types';

const GEMINI_ORIGIN = 'https://gemini.google.com';
const THREAD_PATH_RE = /^\/(?:u\/\d+\/)?app\/([a-zA-Z0-9_-]{4,128})(?:\/|$)/;

export function isGeminiUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === GEMINI_ORIGIN;
  } catch {
    return false;
  }
}

export function extractThreadId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.origin !== GEMINI_ORIGIN) return null;
    const match = THREAD_PATH_RE.exec(parsed.pathname);
    return match?.[1] ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

export function normalizeThreadInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return extractThreadId(trimmed);
  }
  const clean = trimmed.replace(/^\/+|\/+$/g, '');
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(clean)) return null;
  return clean.toLowerCase();
}

export function isUrlInScope(
  url: string,
  config: Pick<ExtensionConfig, 'scopeMode' | 'pinnedThreads'>,
): boolean {
  if (!isGeminiUrl(url)) return false;
  if (config.scopeMode === 'all') return true;
  const threadId = extractThreadId(url);
  if (!threadId) return false;
  return config.pinnedThreads.some((pinned) => pinned.toLowerCase() === threadId);
}

export function isSnoozed(
  config: Pick<ExtensionConfig, 'snoozeUntil'>,
  now: number = Date.now(),
): boolean {
  return config.snoozeUntil !== null && config.snoozeUntil > now;
}
