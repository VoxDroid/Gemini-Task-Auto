export type ScopeMode = 'all' | 'pinned';
export type MatchMode = 'exact' | 'contains' | 'regex' | 'selector';
export type AuditOutcome =
  | 'confirmed'
  | 'blocked_safety'
  | 'circuit_tripped'
  | 'dry_run'
  | 'click_failed';

export interface ConfirmRule {
  id: string;
  name: string;
  enabled: boolean;
  mode: MatchMode;
  pattern: string;
  requireContext: boolean;
  builtIn: boolean;
}

export interface HudPosition {
  x: number;
  y: number;
}

export interface ExtensionConfig {
  enabled: boolean;
  dryRun: boolean;
  strictContext: boolean;
  showHud: boolean;
  hudPosition: HudPosition | null;
  scopeMode: ScopeMode;
  pinnedThreads: string[];
  confirmDelayMs: number;
  cooldownMs: number;
  burstLimit: number;
  burstWindowMs: number;
  snoozeUntil: number | null;
  safetyGuardEnabled: boolean;
  dangerKeywords: string[];
  rules: ConfirmRule[];
}

export interface AuditEntry {
  id: string;
  timestamp: number;
  threadId: string | null;
  url: string;
  ruleId: string;
  ruleName: string;
  buttonText: string;
  outcome: AuditOutcome;
  reason: string;
  contextSnippet: string;
}

export interface TabRuntimeStatus {
  tabId: number;
  url: string;
  threadId: string | null;
  active: boolean;
  inScope: boolean;
  snoozed: boolean;
  circuitTripped: boolean;
  sessionConfirmed: number;
  sessionBlocked: number;
  lastEventAt: number | null;
}

export interface BackupPayload {
  version: 1;
  exportedAt: number;
  config: ExtensionConfig;
}

export type RuntimeMessage =
  | { type: 'GET_CONFIG' }
  | { type: 'SET_CONFIG'; patch: Partial<ExtensionConfig> }
  | { type: 'TOGGLE_ENABLED' }
  | { type: 'SET_SNOOZE'; durationMs: number | null }
  | { type: 'GET_AUDIT_LOG' }
  | { type: 'CLEAR_AUDIT_LOG' }
  | { type: 'APPEND_AUDIT'; entry: AuditEntry }
  | { type: 'GET_TAB_STATUS'; tabId?: number }
  | { type: 'REPORT_TAB_STATUS'; status: Omit<TabRuntimeStatus, 'tabId'> }
  | { type: 'START_PICKER'; tabId?: number }
  | { type: 'CANCEL_PICKER'; tabId?: number }
  | { type: 'RESET_CIRCUIT'; tabId?: number }
  | { type: 'TRIGGER_SCAN'; tabId?: number }
  | { type: 'EXPORT_BACKUP' }
  | { type: 'IMPORT_BACKUP'; json: string };

export type MessageResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string };
