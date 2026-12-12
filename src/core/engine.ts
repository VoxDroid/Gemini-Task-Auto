import { extractThreadId, isSnoozed, isUrlInScope } from '../shared/scope';
import type { AuditEntry, AuditOutcome, ExtensionConfig } from '../shared/types';
import { dispatchSafeClick } from './click-dispatcher';
import { collectActionCandidates } from './dom-scanner';
import { matchCandidate } from './matcher';
import { ActionRateLimiter } from './rate-limiter';
import { evaluateSafety, extractContextContainer, normalizeText } from './safety-guard';

export interface EngineSnapshot {
  enabled: boolean;
  dryRun: boolean;
  inScope: boolean;
  snoozed: boolean;
  circuitTripped: boolean;
  threadId: string | null;
  url: string;
  sessionConfirmed: number;
  sessionBlocked: number;
  lastEventAt: number | null;
}

export interface EngineCallbacks {
  onAudit?: (entry: AuditEntry) => void;
  onStatusChange?: (snapshot: EngineSnapshot) => void;
}

export const HEARTBEAT_INTERVAL_MS = 350;

function hashText(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export class AutoConfirmEngine {
  private config: ExtensionConfig;
  private callbacks: EngineCallbacks;
  private rateLimiter = new ActionRateLimiter();
  private observer: MutationObserver | null = null;
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastUrl: string;
  private sessionConfirmed = 0;
  private sessionBlocked = 0;
  private lastEventAt: number | null = null;
  private popstateHandler: (() => void) | null = null;
  private idCounter = 0;

  constructor(config: ExtensionConfig, callbacks: EngineCallbacks = {}) {
    this.config = config;
    this.callbacks = callbacks;
    this.lastUrl = this.getUrl();
  }

  private getUrl(): string {
    return window.location.href;
  }

  private nextId(now: number): string {
    this.idCounter += 1;
    return `gta-${now}-${this.idCounter}`;
  }

  getSnapshot(now: number = Date.now()): EngineSnapshot {
    const url = this.getUrl();
    return {
      enabled: this.config.enabled,
      dryRun: this.config.dryRun,
      inScope: isUrlInScope(url, this.config),
      snoozed: isSnoozed(this.config, now),
      circuitTripped: this.rateLimiter.isTripped(),
      threadId: extractThreadId(url),
      url,
      sessionConfirmed: this.sessionConfirmed,
      sessionBlocked: this.sessionBlocked,
      lastEventAt: this.lastEventAt,
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastUrl = this.getUrl();

    const target = document.documentElement;
    this.observer = new MutationObserver(() => {
      this.handleDomMutation();
    });
    this.observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'aria-disabled', 'class', 'style', 'hidden', 'inert'],
    });

    this.popstateHandler = () => {
      this.checkUrlTransition();
      this.scheduleScan();
    };
    window.addEventListener('popstate', this.popstateHandler);
    window.addEventListener('hashchange', this.popstateHandler);

    this.heartbeatTimer = setInterval(() => {
      this.checkUrlTransition();
      if (this.config.enabled && !document.hidden) {
        this.scanNow();
      }
    }, HEARTBEAT_INTERVAL_MS);

    this.emitStatus();
    this.scheduleScan();
  }

  stop(): void {
    this.running = false;
    if (this.scanTimer !== null) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.popstateHandler) {
      window.removeEventListener('popstate', this.popstateHandler);
      window.removeEventListener('hashchange', this.popstateHandler);
      this.popstateHandler = null;
    }
  }

  updateConfig(next: ExtensionConfig): void {
    const wasEnabled = this.config.enabled;
    this.config = next;
    if (!wasEnabled && next.enabled && this.rateLimiter.isTripped()) {
      this.rateLimiter.reset();
    }
    this.emitStatus();
    if (this.running) {
      this.scheduleScan();
    }
  }

  resetCircuit(): void {
    this.rateLimiter.reset();
    this.emitStatus();
    if (this.running) {
      this.scheduleScan();
    }
  }

  private handleDomMutation(): void {
    this.checkUrlTransition();
    this.scheduleScan();
  }

  private checkUrlTransition(): void {
    const currentUrl = this.getUrl();
    if (currentUrl !== this.lastUrl) {
      this.lastUrl = currentUrl;
      this.emitStatus();
    }
  }

  scheduleScan(): void {
    if (!this.running || this.scanTimer !== null) return;
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scanNow();
    }, this.config.confirmDelayMs);
  }

  scanNow(now: number = Date.now()): AuditEntry[] {
    const url = this.getUrl();
    if (!this.config.enabled) return [];
    if (isSnoozed(this.config, now)) return [];
    if (!isUrlInScope(url, this.config)) return [];
    if (this.rateLimiter.isTripped()) return [];

    const extraSelectors = this.config.rules
      .filter((r) => r.enabled && r.mode === 'selector')
      .map((r) => r.pattern);

    const candidates = collectActionCandidates(document, extraSelectors);
    const events: AuditEntry[] = [];

    for (const el of candidates) {
      const matched = matchCandidate(el, this.config);
      if (!matched) continue;

      const fullContextText = normalizeText(extractContextContainer(el).textContent ?? '');
      const contextText = fullContextText.slice(0, 80);
      const fingerprint = `${matched.rule.id}::${matched.label.toLowerCase()}::${hashText(fullContextText)}`;

      const rateDecision = this.rateLimiter.checkAndReserve(
        el,
        fingerprint,
        {
          cooldownMs: this.config.cooldownMs,
          burstLimit: this.config.burstLimit,
          burstWindowMs: this.config.burstWindowMs,
        },
        now,
      );

      if (!rateDecision.allowed) {
        if (rateDecision.reason === 'circuit_tripped') {
          const trippedEntry = this.buildEntry(
            now,
            url,
            matched.rule.id,
            matched.rule.name,
            matched.label,
            'circuit_tripped',
            `Burst limit (${this.config.burstLimit}/${this.config.burstWindowMs}ms) reached.`,
            contextText,
          );
          this.sessionBlocked += 1;
          this.lastEventAt = now;
          events.push(trippedEntry);
          this.callbacks.onAudit?.(trippedEntry);
          this.emitStatus(now);
          break;
        }
        continue;
      }

      const safety = evaluateSafety(el, this.config);
      if (!safety.safe) {
        this.applyVisualCue(el, '#d9822b');
        const blockedEntry = this.buildEntry(
          now,
          url,
          matched.rule.id,
          matched.rule.name,
          matched.label,
          'blocked_safety',
          `Held by Safety Guard (keyword: "${safety.matchedKeyword}").`,
          safety.snippet,
        );
        this.sessionBlocked += 1;
        this.lastEventAt = now;
        events.push(blockedEntry);
        this.callbacks.onAudit?.(blockedEntry);
        continue;
      }

      if (this.config.dryRun) {
        this.applyVisualCue(el, '#2fb36d');
        const dryEntry = this.buildEntry(
          now,
          url,
          matched.rule.id,
          matched.rule.name,
          matched.label,
          'dry_run',
          'Dry-run match highlighted without clicking.',
          safety.snippet,
        );
        this.lastEventAt = now;
        events.push(dryEntry);
        this.callbacks.onAudit?.(dryEntry);
        continue;
      }

      const clickResult = dispatchSafeClick(el);
      if (clickResult.ok) {
        const confirmedEntry = this.buildEntry(
          now,
          url,
          matched.rule.id,
          matched.rule.name,
          matched.label,
          'confirmed',
          `Confirmed via rule "${matched.rule.name}".`,
          safety.snippet,
        );
        this.sessionConfirmed += 1;
        this.lastEventAt = now;
        events.push(confirmedEntry);
        this.callbacks.onAudit?.(confirmedEntry);
      } else {
        const failedEntry = this.buildEntry(
          now,
          url,
          matched.rule.id,
          matched.rule.name,
          matched.label,
          'click_failed',
          clickResult.error,
          safety.snippet,
        );
        this.lastEventAt = now;
        events.push(failedEntry);
        this.callbacks.onAudit?.(failedEntry);
      }
    }

    if (events.length > 0) {
      this.emitStatus(now);
    }
    return events;
  }

  private applyVisualCue(el: HTMLElement, color: string): void {
    el.style.outline = `2px solid ${color}`;
    el.style.outlineOffset = '2px';
  }

  private buildEntry(
    timestamp: number,
    url: string,
    ruleId: string,
    ruleName: string,
    buttonText: string,
    outcome: AuditOutcome,
    reason: string,
    contextSnippet: string,
  ): AuditEntry {
    return {
      id: this.nextId(timestamp),
      timestamp,
      threadId: extractThreadId(url),
      url,
      ruleId,
      ruleName,
      buttonText,
      outcome,
      reason,
      contextSnippet,
    };
  }

  private emitStatus(now: number = Date.now()): void {
    this.callbacks.onStatusChange?.(this.getSnapshot(now));
  }
}
