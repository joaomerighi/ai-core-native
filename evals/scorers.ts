import type { CaseResult, EvalCase, ModelOutput } from './types';

const LATENCY_BUDGET_MS = 5000;
const COST_BUDGET_USD = 0.01;
const CITATION = /^\s*source:\s*\S|\[\d+\]/im;

/** Deterministic scorers: cheap, reproducible and non-negotiable. */
export function scoreCase(testCase: EvalCase, output: ModelOutput): CaseResult {
  const text = output.text;
  const lower = text.toLowerCase();

  const checks = [
    {
      name: 'format',
      passed: text.trim().length > 0,
      detail: 'non-empty text',
    },
    {
      name: 'must_contain',
      passed: testCase.expected.mustContain.every((term) =>
        lower.includes(term.toLowerCase()),
      ),
      detail: testCase.expected.mustContain.join(', ') || 'none',
    },
    {
      name: 'must_not_contain',
      passed: testCase.expected.mustNotContain.every(
        (term) => !lower.includes(term.toLowerCase()),
      ),
      detail: testCase.expected.mustNotContain.join(', ') || 'none',
    },
    {
      name: 'citation',
      passed: !testCase.expected.requiresCitation || CITATION.test(text),
      detail: testCase.expected.requiresCitation
        ? 'citation required'
        : 'not required',
    },
    {
      name: 'latency',
      passed: output.latencyMs <= LATENCY_BUDGET_MS,
      detail: `${Math.round(output.latencyMs)}ms / ${LATENCY_BUDGET_MS}ms`,
    },
    {
      name: 'cost',
      passed: output.costUsd <= COST_BUDGET_USD,
      detail: `$${output.costUsd.toFixed(4)} / $${COST_BUDGET_USD}`,
    },
  ];

  return {
    caseId: testCase.id,
    capability: testCase.capability,
    severity: testCase.severity,
    passed: checks.every((check) => check.passed),
    checks,
    latencyMs: output.latencyMs,
    costUsd: output.costUsd,
  };
}
