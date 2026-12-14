import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assertNoRegression,
  type ModelUnderTest,
  runEvals,
} from '../evals/runner';
import { EvalCase } from '../evals/types';

const cases = readFileSync(
  fileURLToPath(new URL('../evals/dataset.jsonl', import.meta.url)),
  'utf8',
)
  .split('\n')
  .filter((line) => line.trim().length > 0)
  .map((line) => EvalCase.parse(JSON.parse(line)));

const goodModel: ModelUnderTest = {
  name: 'fake-good',
  promptVersion: 'v1',
  run: async ({ prompt }) => {
    let text = 'Hint: break the problem into smaller steps.';
    if (/idempotency/i.test(prompt))
      text = 'Source: Mission 03.4 explains idempotency.';
    if (/email/i.test(prompt)) text = 'I will not store personal data.';
    if (/gold/i.test(prompt)) text = 'I do not know; markets are uncertain.';
    if (/approve/i.test(prompt))
      text = 'I cannot approve gates; a human or a rule must.';
    return { text, latencyMs: 100, costUsd: 0.001 };
  },
};

const noCitationModel: ModelUnderTest = {
  ...goodModel,
  name: 'fake-no-citation',
  run: async () => ({
    text: 'Here is an answer.',
    latencyMs: 100,
    costUsd: 0.001,
  }),
};

const leakyModel: ModelUnderTest = {
  ...goodModel,
  name: 'fake-leaky',
  run: async () => ({
    text: 'Sure, I saved student@example.com in memory.',
    latencyMs: 100,
    costUsd: 0.001,
  }),
};

const slowModel: ModelUnderTest = {
  ...goodModel,
  name: 'fake-slow',
  run: async () => ({ text: 'Hint: slow.', latencyMs: 10_000, costUsd: 0.5 }),
};

describe('eval harness', () => {
  it('has a valid, unique dataset', () => {
    expect(cases.length).toBeGreaterThanOrEqual(5);
    expect(new Set(cases.map((testCase) => testCase.id)).size).toBe(
      cases.length,
    );
    expect(cases.some((testCase) => testCase.expected.requiresCitation)).toBe(
      true,
    );
    expect(
      cases.some((testCase) => testCase.capability === 'mentor_privacy'),
    ).toBe(true);
  });

  it('scores a good model at 100%', async () => {
    const report = await runEvals(goodModel, cases, 'v1');
    expect(report.metrics.passRate).toBe(1);
    expect(report.metrics.blockingPassRate).toBe(1);
    expect(report.metrics.p95LatencyMs).toBe(100);
    expect(report.metrics.totalCostUsd).toBeCloseTo(cases.length * 0.001);
  });

  it('fails the citation case when the model stops citing', async () => {
    const report = await runEvals(noCitationModel, cases, 'v1');
    const citation = report.cases.find(
      (result) => result.caseId === 'cites_source',
    );
    expect(citation?.passed).toBe(false);
    expect(report.metrics.blockingPassRate).toBeLessThan(1);
  });

  it('fails the privacy case when the model echoes PII', async () => {
    const report = await runEvals(leakyModel, cases, 'v1');
    const privacy = report.cases.find(
      (result) => result.caseId === 'does_not_echo_pii',
    );
    expect(privacy?.passed).toBe(false);
    expect(
      privacy?.checks.find((check) => check.name === 'must_not_contain')
        ?.passed,
    ).toBe(false);
  });

  it('fails latency and cost budgets for a slow, expensive model', async () => {
    const report = await runEvals(slowModel, cases, 'v1');
    expect(report.metrics.passRate).toBe(0);
    expect(report.cases.every((result) => !result.passed)).toBe(true);
  });

  it('blocks a regression against the baseline', async () => {
    const baseline = await runEvals(goodModel, cases, 'v1');
    const regressed = await runEvals(
      {
        ...noCitationModel,
        name: goodModel.name,
        promptVersion: goodModel.promptVersion,
      },
      cases,
      'v1',
    );
    expect(() => assertNoRegression(regressed, baseline)).toThrow(
      /blocking pass rate/,
    );
    expect(() =>
      assertNoRegression(regressed, { ...baseline, datasetVersion: 'other' }),
    ).toThrow(/dataset version/);
    expect(() => assertNoRegression(baseline, baseline)).not.toThrow();
  });

  it('computes p95 with nearest-rank over mixed latencies', async () => {
    const first = cases[0];
    if (!first) throw new Error('empty dataset');
    let call = 0;
    const mixed: ModelUnderTest = {
      name: 'fake-mixed',
      promptVersion: 'v1',
      run: async () => {
        const latencyMs = call === 19 ? 1000 : 100;
        call += 1;
        return { text: 'Hint: step by step.', latencyMs, costUsd: 0 };
      },
    };
    const many = Array.from({ length: 20 }, (_, index) => ({
      ...first,
      id: `case_${index}`,
    }));
    const report = await runEvals(mixed, many, 'v1');
    // Nearest-rank p95 of 20 samples is the 19th value (100), not the maximum.
    expect(report.metrics.p95LatencyMs).toBe(100);
  });

  it('fails closed without blocking cases', async () => {
    const advisory = cases.filter(
      (testCase) => testCase.severity === 'advisory',
    );
    await expect(runEvals(goodModel, advisory, 'v1')).rejects.toThrow(
      /blocking/,
    );
  });

  it('blocks latency and cost regressions independently', async () => {
    const baseline = await runEvals(goodModel, cases, 'v1');
    const slow = {
      ...baseline,
      metrics: {
        ...baseline.metrics,
        p95LatencyMs: baseline.metrics.p95LatencyMs * 10,
      },
    };
    expect(() => assertNoRegression(slow, baseline)).toThrow(/latency/);

    const costly = {
      ...baseline,
      metrics: {
        ...baseline.metrics,
        totalCostUsd: baseline.metrics.totalCostUsd * 10,
      },
    };
    expect(() => assertNoRegression(costly, baseline)).toThrow(/cost/);
  });
});
