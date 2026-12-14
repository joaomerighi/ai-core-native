import { describe, expect, it, vi } from 'vitest';
import {
  type AiCallEvent,
  GatewayError,
  ModelGateway,
  type ModelProvider,
  type ModelRoute,
  type Task,
} from '../src/ai/gateway';

const request = { prompt: 'SECRET_PROMPT_TEXT', promptVersion: 'v1' };
const pricing = {
  'p:m': { inputPer1k: 0.001, outputPer1k: 0.002 },
  'q:m2': { inputPer1k: 0.001, outputPer1k: 0.002 },
};
const routes = {
  mentor_hint: {
    primary: { provider: 'p', model: 'm' },
    fallback: { provider: 'q', model: 'm2' },
  },
  assessment_preliminary: { primary: { provider: 'p', model: 'm' } },
  content_draft: { primary: { provider: 'p', model: 'm' } },
} satisfies Record<Task, ModelRoute>;

const provider = (
  id: string,
  behavior: () => Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
  }> = async () => ({
    text: `${id}-text`,
    inputTokens: 1000,
    outputTokens: 1000,
  }),
): ModelProvider & { calls: number } => {
  const instance = {
    id,
    calls: 0,
    complete: vi.fn(async () => {
      instance.calls += 1;
      return behavior();
    }),
  };
  return instance;
};

const gateway = (
  providers: ModelProvider[],
  events: AiCallEvent[],
  overrides: Partial<ConstructorParameters<typeof ModelGateway>[0]> = {},
) =>
  new ModelGateway({
    providers,
    routes,
    pricing,
    budget: {
      maxCostUsdPerCall: 1,
      maxCostUsdPerDay: 10,
      maxLatencyMs: 100,
    },
    log: (event) => events.push(event),
    ...overrides,
  });

describe('model gateway', () => {
  it('routes a task and logs usage without prompt content', async () => {
    const events: AiCallEvent[] = [];
    const p = provider('p');
    const result = await gateway([p], events).complete('mentor_hint', request);
    expect(result.provider).toBe('p');
    expect(result.text).toBe('p-text');
    expect(result.costUsd).toBeCloseTo(0.003);
    expect(events).toHaveLength(1);
    expect(events[0]?.outcome).toBe('ok');
    expect(events[0]?.inputTokens).toBe(1000);
    expect(JSON.stringify(events)).not.toContain('SECRET_PROMPT_TEXT');
  });

  it('falls back when the primary fails or times out', async () => {
    const events: AiCallEvent[] = [];
    const failing = provider('p', async () => {
      throw new Error('boom');
    });
    const slow = provider('p', () => new Promise(() => {}));
    const q = provider('q');
    expect(
      (await gateway([failing, q], events).complete('mentor_hint', request))
        .provider,
    ).toBe('q');
    expect(
      (
        await gateway([slow, q], events, { timeoutMs: 10 }).complete(
          'mentor_hint',
          request,
        )
      ).provider,
    ).toBe('q');
    expect(events.filter((event) => event.outcome === 'error')).toHaveLength(2);
  });

  it('opens the breaker and retries only after the cooldown', async () => {
    let nowMs = 1_000_000;
    const events: AiCallEvent[] = [];
    const failing = provider('p', async () => {
      throw new Error('boom');
    });
    const q = provider('q');
    const gw = gateway([failing, q], events, {
      breaker: {
        failureThreshold: 2,
        cooldownMs: 1000,
        now: () => nowMs,
      },
      now: () => new Date(nowMs),
    });
    await gw.complete('mentor_hint', request);
    await gw.complete('mentor_hint', request);
    expect(failing.calls).toBe(2);
    await gw.complete('mentor_hint', request);
    expect(failing.calls).toBe(2);
    nowMs += 1001;
    await gw.complete('mentor_hint', request);
    expect(failing.calls).toBe(3);
  });

  it('enforces per-call and daily budgets', async () => {
    const events: AiCallEvent[] = [];
    const p = provider('p');
    await expect(
      gateway([p], events, {
        budget: {
          maxCostUsdPerCall: 0.001,
          maxCostUsdPerDay: 10,
          maxLatencyMs: 100,
        },
      }).complete('mentor_hint', request),
    ).rejects.toMatchObject({ code: 'AI_BUDGET_EXCEEDED' });

    const gw = gateway([p], events, {
      budget: {
        maxCostUsdPerCall: 1,
        maxCostUsdPerDay: 0.004,
        maxLatencyMs: 100,
      },
    });
    await gw.complete('mentor_hint', request);
    await expect(gw.complete('mentor_hint', request)).rejects.toMatchObject({
      code: 'AI_BUDGET_EXCEEDED',
    });
  });

  it('does not poison the breaker with budget rejections', async () => {
    const events: AiCallEvent[] = [];
    let call = 0;
    const p = provider('p', async () => {
      call += 1;
      return call === 1
        ? { text: 'big', inputTokens: 100000, outputTokens: 0 }
        : { text: 'ok', inputTokens: 1, outputTokens: 0 };
    });
    const gw = gateway([p], events, {
      budget: {
        maxCostUsdPerCall: 0.001,
        maxCostUsdPerDay: 10,
        maxLatencyMs: 100,
      },
      breaker: { failureThreshold: 1, cooldownMs: 1000, now: () => 0 },
    });
    await expect(gw.complete('mentor_hint', request)).rejects.toMatchObject({
      code: 'AI_BUDGET_EXCEEDED',
    });
    await expect(gw.complete('mentor_hint', request)).resolves.toMatchObject({
      provider: 'p',
    });
  });

  it('fails closed on missing pricing', async () => {
    const events: AiCallEvent[] = [];
    await expect(
      gateway([provider('p')], events, { pricing: {} }).complete(
        'mentor_hint',
        request,
      ),
    ).rejects.toBeInstanceOf(GatewayError);
  });
});
