interface BreakerState {
  failures: number;
  openedAt: number | null;
}

export interface BreakerOptions {
  failureThreshold: number;
  cooldownMs: number;
  now?: () => number;
}

/** Per provider/model breaker: open after N failures, retry after a cooldown. */
export class CircuitBreaker {
  private readonly states = new Map<string, BreakerState>();
  private readonly now: () => number;

  constructor(private readonly options: BreakerOptions) {
    this.now = options.now ?? Date.now;
  }

  private key(provider: string, model: string): string {
    return `${provider}:${model}`;
  }

  allow(provider: string, model: string): boolean {
    const state = this.states.get(this.key(provider, model));
    if (!state || state.openedAt === null) return true;
    return this.now() - state.openedAt >= this.options.cooldownMs;
  }

  success(provider: string, model: string): void {
    this.states.set(this.key(provider, model), {
      failures: 0,
      openedAt: null,
    });
  }

  failure(provider: string, model: string): void {
    const key = this.key(provider, model);
    const state = this.states.get(key) ?? { failures: 0, openedAt: null };
    const failures = state.failures + 1;
    this.states.set(key, {
      failures,
      openedAt: failures >= this.options.failureThreshold ? this.now() : null,
    });
  }
}
