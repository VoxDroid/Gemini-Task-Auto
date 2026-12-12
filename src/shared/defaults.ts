import type { AuditEntry, AuditOutcome, ConfirmRule, ExtensionConfig, MatchMode } from './types';

export const CONFIG_STORAGE_KEY = 'gtaConfig';
export const AUDIT_STORAGE_KEY = 'gtaAuditLog';
export const CURRENT_SCHEMA_VERSION = 3;
export const MAX_AUDIT_ENTRIES = 200;
export const MAX_REGEX_LENGTH = 120;

export const DEFAULT_DANGER_KEYWORDS: readonly string[] = [
  'delete',
  'permanently',
  'remove all',
  'revoke',
  'purchase',
  'payment',
  'billing',
  'sign out',
  'clear all',
  'overwrite',
];

export const DEFAULT_RULES: readonly ConfirmRule[] = [
  {
    id: 'rule-gemini-card-primary',
    name: 'Gemini Confirmation Card',
    enabled: true,
    mode: 'selector',
    pattern:
      '[data-test-id="confirmation-action-card"] button[data-test-id^="confirmation-primary-button"]',
    requireContext: false,
    builtIn: true,
  },
  {
    id: 'rule-allow',
    name: 'Allow Action',
    enabled: true,
    mode: 'exact',
    pattern: 'Allow',
    requireContext: false,
    builtIn: true,
  },
  {
    id: 'rule-allow-once',
    name: 'Allow Once',
    enabled: true,
    mode: 'exact',
    pattern: 'Allow once',
    requireContext: false,
    builtIn: true,
  },
  {
    id: 'rule-allow-always',
    name: 'Allow Always',
    enabled: true,
    mode: 'exact',
    pattern: 'Allow always',
    requireContext: false,
    builtIn: true,
  },
  {
    id: 'rule-confirm',
    name: 'Confirm Action',
    enabled: true,
    mode: 'exact',
    pattern: 'Confirm',
    requireContext: true,
    builtIn: true,
  },
  {
    id: 'rule-approve',
    name: 'Approve Action',
    enabled: false,
    mode: 'exact',
    pattern: 'Approve',
    requireContext: true,
    builtIn: true,
  },
  {
    id: 'rule-continue',
    name: 'Continue Prompt',
    enabled: false,
    mode: 'exact',
    pattern: 'Continue',
    requireContext: true,
    builtIn: true,
  },
];

const VALID_MATCH_MODES: ReadonlySet<MatchMode> = new Set([
  'exact',
  'contains',
  'regex',
  'selector',
]);

const VALID_OUTCOMES: ReadonlySet<AuditOutcome> = new Set([
  'confirmed',
  'blocked_safety',
  'circuit_tripped',
  'dry_run',
  'click_failed',
]);

// Detects nested quantifiers such as (a+)+, (a*)*, (a|aa)+, or (\w+)+?
const REDOS_NESTED_QUANTIFIER_RE = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*[+*{]/;

export function createDefaultConfig(): ExtensionConfig {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    enabled: true,
    dryRun: false,
    strictContext: false,
    showHud: true,
    hudPosition: null,
    scopeMode: 'all',
    pinnedThreads: [],
    confirmDelayMs: 40,
    cooldownMs: 300,
    burstLimit: 30,
    burstWindowMs: 10000,
    snoozeUntil: null,
    safetyGuardEnabled: false,
    dangerKeywords: [...DEFAULT_DANGER_KEYWORDS],
    rules: DEFAULT_RULES.map((rule) => ({ ...rule })),
  };
}

export function isSafeRegexPattern(pattern: string): boolean {
  if (typeof pattern !== 'string') return false;
  const trimmed = pattern.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_REGEX_LENGTH) return false;
  if (REDOS_NESTED_QUANTIFIER_RE.test(trimmed)) return false;
  try {
    new RegExp(trimmed, 'i');
    return true;
  } catch {
    return false;
  }
}

export function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeStringList(raw: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function sanitizeRule(raw: unknown): ConfirmRule | null {
  if (!isPlainRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const mode = typeof raw.mode === 'string' && VALID_MATCH_MODES.has(raw.mode as MatchMode)
    ? (raw.mode as MatchMode)
    : null;
  const pattern = typeof raw.pattern === 'string' ? raw.pattern.trim() : '';

  if (!id || !name || !mode || !pattern) return null;
  if (mode === 'regex' && !isSafeRegexPattern(pattern)) return null;

  return {
    id: id.slice(0, 80),
    name: name.slice(0, 80),
    enabled: Boolean(raw.enabled),
    mode,
    pattern: pattern.slice(0, 240),
    requireContext: typeof raw.requireContext === 'boolean' ? raw.requireContext : true,
    builtIn: Boolean(raw.builtIn),
  };
}

function sanitizeHudPosition(raw: unknown): { x: number; y: number } | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.x !== 'number' || !Number.isFinite(raw.x)) return null;
  if (typeof raw.y !== 'number' || !Number.isFinite(raw.y)) return null;
  return {
    x: clampInteger(raw.x, 16, 0, 10000),
    y: clampInteger(raw.y, 16, 0, 10000),
  };
}

export function sanitizeConfig(raw: unknown): ExtensionConfig {
  const defaults = createDefaultConfig();
  if (!isPlainRecord(raw)) return defaults;

  const isLegacySchema = raw.schemaVersion !== CURRENT_SCHEMA_VERSION;
  const rules: ConfirmRule[] = [];
  if (Array.isArray(raw.rules)) {
    const seenIds = new Set<string>();
    for (const candidate of raw.rules) {
      const clean = sanitizeRule(candidate);
      if (!clean || seenIds.has(clean.id)) continue;
      if (isLegacySchema && clean.builtIn) continue;
      seenIds.add(clean.id);
      rules.push(clean);
    }
  }

  const finalRules = isLegacySchema
    ? [...defaults.rules, ...rules]
    : rules.length > 0
      ? rules
      : defaults.rules;

  const snoozeUntil =
    typeof raw.snoozeUntil === 'number' && Number.isFinite(raw.snoozeUntil) && raw.snoozeUntil > 0
      ? Math.round(raw.snoozeUntil)
      : null;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    dryRun: typeof raw.dryRun === 'boolean' ? raw.dryRun : defaults.dryRun,
    strictContext: isLegacySchema
      ? defaults.strictContext
      : typeof raw.strictContext === 'boolean'
        ? raw.strictContext
        : defaults.strictContext,
    showHud: typeof raw.showHud === 'boolean' ? raw.showHud : defaults.showHud,
    hudPosition: sanitizeHudPosition(raw.hudPosition),
    scopeMode: raw.scopeMode === 'pinned' ? 'pinned' : 'all',
    pinnedThreads: normalizeStringList(raw.pinnedThreads, defaults.pinnedThreads).map((t) =>
      t.toLowerCase(),
    ),
    confirmDelayMs: isLegacySchema
      ? defaults.confirmDelayMs
      : clampInteger(raw.confirmDelayMs, defaults.confirmDelayMs, 0, 3000),
    cooldownMs: isLegacySchema
      ? defaults.cooldownMs
      : clampInteger(raw.cooldownMs, defaults.cooldownMs, 200, 30000),
    burstLimit: isLegacySchema
      ? defaults.burstLimit
      : clampInteger(raw.burstLimit, defaults.burstLimit, 1, 50),
    burstWindowMs: clampInteger(raw.burstWindowMs, defaults.burstWindowMs, 1000, 60000),
    snoozeUntil,
    safetyGuardEnabled: isLegacySchema
      ? defaults.safetyGuardEnabled
      : typeof raw.safetyGuardEnabled === 'boolean'
        ? raw.safetyGuardEnabled
        : defaults.safetyGuardEnabled,
    dangerKeywords: normalizeStringList(raw.dangerKeywords, defaults.dangerKeywords),
    rules: finalRules,
  };
}

export function sanitizeAuditLog(raw: unknown): AuditEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: AuditEntry[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const outcome =
      typeof item.outcome === 'string' && VALID_OUTCOMES.has(item.outcome as AuditOutcome)
        ? (item.outcome as AuditOutcome)
        : null;
    if (!id || !outcome) continue;

    entries.push({
      id: id.slice(0, 80),
      timestamp:
        typeof item.timestamp === 'number' && Number.isFinite(item.timestamp)
          ? Math.round(item.timestamp)
          : 0,
      threadId: typeof item.threadId === 'string' && item.threadId ? item.threadId : null,
      url: typeof item.url === 'string' ? item.url.slice(0, 500) : '',
      ruleId: typeof item.ruleId === 'string' ? item.ruleId.slice(0, 80) : '',
      ruleName: typeof item.ruleName === 'string' ? item.ruleName.slice(0, 80) : '',
      buttonText: typeof item.buttonText === 'string' ? item.buttonText.slice(0, 120) : '',
      outcome,
      reason: typeof item.reason === 'string' ? item.reason.slice(0, 200) : '',
      contextSnippet:
        typeof item.contextSnippet === 'string' ? item.contextSnippet.slice(0, 280) : '',
    });
    if (entries.length >= MAX_AUDIT_ENTRIES) break;
  }
  return entries;
}
