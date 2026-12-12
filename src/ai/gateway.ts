import { type BreakerOptions, CircuitBreaker } from './circuit-breaker';

export type Task = 'mentor_hint' | 'assessment_preliminary' | 'content_draft';

export interface ModelRequest {
  prompt: string;
  context?: string;
  promptVersion: string;
}

export interface CompletionOutput {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export interface ModelProvider {
  readonly id: string;
  complete(
    model: string,
    request: ModelRequest,
    signal: AbortSignal,
  ): Promise<CompletionOutput>;
}

export interface ModelRef {
  provider: string;
  model: string;
}

export interface ModelRoute {
  primary: ModelRef;
  fallback?: ModelRef;
}

export interface ModelPrice {
  inputPer1k: number;
  outputPer1k: number;
}

export interface Budget {
  maxCostUsdPerCall: number;
  maxCostUsdPerDay: number;
  maxLatencyMs: number;
}

export interface AiCallEvent {
  event: 'ai_call';
  task: Task;
  provider: string;
  model: string;
  promptVersion: string;
  outcome: 'ok' | 'error' | 'budget';
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  code?: string;
}

export interface GatewayOptions {
  providers: ModelProvider[];
  routes: Record<Task, ModelRoute>;
  pricing: Record<string, ModelPrice>;
  budget: Budget;
  breaker?: BreakerOptions;
  now?: () => Date;
  log?: (event: AiCallEvent) => void;
  timeoutMs?: number;
}

export interface GatewayResult {
  text: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}

export class GatewayError extends Error {
  constructor(
    readonly code: 'AI_UNAVAILABLE' | 'AI_BUDGET_EXCEEDED' | 'AI_MISCONFIGURED',
    message: string,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

const priceKey = (ref: ModelRef) => `${ref.provider}:${ref.model}`;

class TimeoutError extends Error {
  constructor() {
    super('AI provider timed out');
    this.name = 'TimeoutError';
  }
}

export class ModelGateway {
  private readonly providers = new Map<string, ModelProvider>();
  private readonly breaker: CircuitBreaker;
  private readonly now: () => Date;
  private readonly log: (event: AiCallEvent) => void;
  private spentDay = '';
  private spentUsd = 0;

  constructor(private readonly options: GatewayOptions) {
    for (const provider of options.providers) {
      if (this.providers.has(provider.id)) {
        throw new GatewayError(
          'AI_MISCONFIGURED',
          `duplicate provider ${provider.id}`,
        );
      }
      this.providers.set(provider.id, provider);
    }
    this.breaker = new CircuitBreaker(
      options.breaker ?? { failureThreshold: 3, cooldownMs: 30_000 },
    );
    this.now = options.now ?? (() => new Date());
    this.log =
      options.log ??
      ((event) => {
        console.log(JSON.stringify(event));
      });
  }

  private dailySpend(): number {
    const day = this.now().toISOString().slice(0, 10);
    if (day !== this.spentDay) {
      this.spentDay = day;
      this.spentUsd = 0;
    }
    return this.spentUsd;
  }

  async complete(task: Task, request: ModelRequest): Promise<GatewayResult> {
    const route = this.options.routes[task];
    if (!route)
      throw new GatewayError('AI_MISCONFIGURED', `no route for ${task}`);
    const candidates = [route.primary, route.fallback].filter(
      (ref): ref is ModelRef => ref !== undefined,
    );
    let lastCode = 'AI_UNAVAILABLE';

    for (const candidate of candidates) {
      if (!this.breaker.allow(candidate.provider, candidate.model)) continue;
      const provider = this.providers.get(candidate.provider);
      const price = this.options.pricing[priceKey(candidate)];
      if (!provider || !price) {
        throw new GatewayError(
          'AI_MISCONFIGURED',
          `provider or pricing missing for ${candidate.provider}/${candidate.model}`,
        );
      }

      const started = performance.now();
      const controller = new AbortController();
      const timeoutMs =
        this.options.timeoutMs ?? this.options.budget.maxLatencyMs;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        if (this.dailySpend() >= this.options.budget.maxCostUsdPerDay) {
          throw new GatewayError(
            'AI_BUDGET_EXCEEDED',
            'daily AI budget exhausted',
          );
        }
        const output = await Promise.race([
          provider.complete(candidate.model, request, controller.signal),
          new Promise<never>((_, reject) => {
            controller.signal.addEventListener(
              'abort',
              () => reject(new TimeoutError()),
              {
                once: true,
              },
            );
          }),
        ]);
        const costUsd =
          (output.inputTokens / 1000) * price.inputPer1k +
          (output.outputTokens / 1000) * price.outputPer1k;
        // The provider already produced (and billed) this call: record it
        // before any cap decision can throw.
        this.spentUsd += costUsd;
        if (costUsd > this.options.budget.maxCostUsdPerCall) {
          throw new GatewayError(
            'AI_BUDGET_EXCEEDED',
            'call cost above the cap',
          );
        }
        if (this.spentUsd > this.options.budget.maxCostUsdPerDay) {
          throw new GatewayError(
            'AI_BUDGET_EXCEEDED',
            'daily AI budget exhausted',
          );
        }
        this.breaker.success(candidate.provider, candidate.model);
        const latencyMs = performance.now() - started;
        this.log({
          event: 'ai_call',
          task,
          provider: candidate.provider,
          model: candidate.model,
          promptVersion: request.promptVersion,
          outcome: 'ok',
          inputTokens: output.inputTokens,
          outputTokens: output.outputTokens,
          costUsd,
          latencyMs,
        });
        return {
          text: output.text,
          provider: candidate.provider,
          model: candidate.model,
          inputTokens: output.inputTokens,
          outputTokens: output.outputTokens,
          costUsd,
          latencyMs,
        };
      } catch (error) {
        lastCode =
          error instanceof GatewayError ? error.code : 'AI_UNAVAILABLE';
        // A budget stop is not a provider fault; keep the breaker closed.
        if (lastCode !== 'AI_BUDGET_EXCEEDED')
          this.breaker.failure(candidate.provider, candidate.model);
        this.log({
          event: 'ai_call',
          task,
          provider: candidate.provider,
          model: candidate.model,
          promptVersion: request.promptVersion,
          outcome: lastCode === 'AI_BUDGET_EXCEEDED' ? 'budget' : 'error',
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          latencyMs: performance.now() - started,
          code: error instanceof Error ? error.name : 'Unknown',
        });
        if (lastCode === 'AI_BUDGET_EXCEEDED') throw error;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new GatewayError('AI_UNAVAILABLE', `every route failed for ${task}`);
  }
}
