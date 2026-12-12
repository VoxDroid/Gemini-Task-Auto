export interface RateLimitDecision {
  allowed: boolean;
  reason: 'ok' | 'already_handled_element' | 'cooldown' | 'circuit_tripped';
}

export class ActionRateLimiter {
  private handledElements = new WeakSet<Element>();
  private lastFingerprintAt = new Map<string, number>();
  private recentActionTimes: number[] = [];
  private circuitTripped = false;

  isTripped(): boolean {
    return this.circuitTripped;
  }

  reset(): void {
    this.handledElements = new WeakSet<Element>();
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

    if (this.handledElements.has(el)) {
      return { allowed: false, reason: 'already_handled_element' };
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

    this.handledElements.add(el);
    this.lastFingerprintAt.set(fingerprint, now);
    this.recentActionTimes.push(now);
    return { allowed: true, reason: 'ok' };
  }
}
