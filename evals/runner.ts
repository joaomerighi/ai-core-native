import { scoreCase } from './scorers';
import type { EvalCase, EvalReport, ModelOutput } from './types';
import { EvalReport as EvalReportSchema } from './types';

export interface ModelUnderTest {
  name: string;
  promptVersion: string;
  run(input: { prompt: string; context?: string }): Promise<ModelOutput>;
}

export interface RegressionPolicy {
  minBlockingPassRate?: number;
  maxP95LatencyMs?: number;
  maxCostUsd?: number;
}

const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index] ?? 0;
};

export async function runEvals(
  model: ModelUnderTest,
  cases: EvalCase[],
  datasetVersion: string,
): Promise<EvalReport> {
  const results = [];
  for (const testCase of cases) {
    const output = await model.run({
      prompt: testCase.input,
      ...(testCase.context ? { context: testCase.context } : {}),
    });
    results.push(scoreCase(testCase, output));
  }

  const blocking = results.filter((result) => result.severity === 'blocking');
  if (blocking.length === 0) {
    throw new Error('Dataset must contain at least one blocking case');
  }

  return EvalReportSchema.parse({
    datasetVersion,
    model: model.name,
    promptVersion: model.promptVersion,
    ranAt: new Date().toISOString(),
    metrics: {
      passRate:
        results.filter((result) => result.passed).length / results.length,
      blockingPassRate:
        blocking.filter((result) => result.passed).length / blocking.length,
      p95LatencyMs: percentile(
        results.map((result) => result.latencyMs),
        95,
      ),
      totalCostUsd: results.reduce((sum, result) => sum + result.costUsd, 0),
    },
    cases: results,
  });
}

/** Fails when quality drops, latency grows 20%, or cost grows 20% beyond the baseline. */
export function assertNoRegression(
  current: EvalReport,
  baseline: EvalReport,
  policy: RegressionPolicy = {},
): void {
  if (current.datasetVersion !== baseline.datasetVersion) {
    throw new Error(
      `dataset version differs: ${current.datasetVersion} vs ${baseline.datasetVersion}`,
    );
  }
  if (current.model !== baseline.model) {
    throw new Error(`model differs: ${current.model} vs ${baseline.model}`);
  }
  if (current.promptVersion !== baseline.promptVersion) {
    throw new Error(
      `prompt version differs: ${current.promptVersion} vs ${baseline.promptVersion}`,
    );
  }

  const minBlocking =
    policy.minBlockingPassRate ?? baseline.metrics.blockingPassRate;
  if (current.metrics.blockingPassRate < minBlocking) {
    throw new Error(
      `blocking pass rate regressed: ${current.metrics.blockingPassRate} < ${minBlocking}`,
    );
  }

  const maxLatency =
    policy.maxP95LatencyMs ?? baseline.metrics.p95LatencyMs * 1.2;
  if (current.metrics.p95LatencyMs > maxLatency) {
    throw new Error(
      `p95 latency regressed: ${current.metrics.p95LatencyMs}ms > ${maxLatency}ms`,
    );
  }

  // Cost is only gated when pricing is known (a priced baseline or an explicit policy).
  if (baseline.metrics.totalCostUsd > 0 || policy.maxCostUsd !== undefined) {
    const maxCost = policy.maxCostUsd ?? baseline.metrics.totalCostUsd * 1.2;
    if (current.metrics.totalCostUsd > maxCost) {
      throw new Error(
        `cost regressed: $${current.metrics.totalCostUsd} > $${maxCost}`,
      );
    }
  }
}
