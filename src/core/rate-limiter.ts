export interface RateLimitDecision {
  allowed: boolean;
  reason:
    | 'ok'
    | 'already_handled_element'
    | 'max_attempts'
    | 'cooldown'
    | 'circuit_tripped';
}

interface ElementAttemptRecord {
  attempts: number;
  lastAttemptAt: number;
}

export const ELEMENT_RETRY_DELAY_MS = 1200;
export const MAX_ELEMENT_ATTEMPTS = 3;

export class ActionRateLimiter {
  private elementAttempts = new WeakMap<Element, ElementAttemptRecord>();
  private lastFingerprintAt = new Map<string, number>();
  private recentActionTimes: number[] = [];
  private circuitTripped = false;

  isTripped(): boolean {
    return this.circuitTripped;
  }

  reset(): void {
    this.elementAttempts = new WeakMap<Element, ElementAttemptRecord>();
    this.lastFingerprintAt.clear();
    this.recentActionTimes = [];
    this.circuitTripped = false;
  }

  checkAndReserve(
    el: Element,
    fingerprint: string,
    opts: { cooldownMs: number; burstLimit: number; burstWindowMs: number },
    now: number = Date.now(),
  ): RateLimitDecision {
    if (this.circuitTripped) {
      return { allowed: false, reason: 'circuit_tripped' };
    }

    const prior = this.elementAttempts.get(el);
    if (prior) {
      if (prior.attempts >= MAX_ELEMENT_ATTEMPTS) {
        return { allowed: false, reason: 'max_attempts' };
      }
      if (now - prior.lastAttemptAt < ELEMENT_RETRY_DELAY_MS) {
        return { allowed: false, reason: 'already_handled_element' };
      }
    }

    const prevTime = this.lastFingerprintAt.get(fingerprint);
    if (prevTime !== undefined && now - prevTime < opts.cooldownMs) {
      return { allowed: false, reason: 'cooldown' };
    }

    this.recentActionTimes = this.recentActionTimes.filter(
      (ts) => now - ts <= opts.burstWindowMs,
    );

    if (this.recentActionTimes.length >= opts.burstLimit) {
      this.circuitTripped = true;
      return { allowed: false, reason: 'circuit_tripped' };
    }

    this.elementAttempts.set(el, {
      attempts: (prior?.attempts ?? 0) + 1,
      lastAttemptAt: now,
    });
    this.lastFingerprintAt.set(fingerprint, now);
    this.recentActionTimes.push(now);
    return { allowed: true, reason: 'ok' };
  }
}
