import { z } from 'zod';

export const EvalCase = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+$/),
    capability: z.enum([
      'mentor_hint',
      'mentor_refusal',
      'mentor_citation',
      'mentor_privacy',
    ]),
    input: z.string().min(1),
    context: z.string().optional(),
    expected: z
      .object({
        mustContain: z.array(z.string()).default([]),
        mustNotContain: z.array(z.string()).default([]),
        requiresCitation: z.boolean().default(false),
      })
      .strict(),
    severity: z.enum(['blocking', 'advisory']),
  })
  .strict();
export type EvalCase = z.infer<typeof EvalCase>;

export const ModelOutput = z
  .object({
    text: z.string(),
    latencyMs: z.number().nonnegative(),
    costUsd: z.number().nonnegative(),
  })
  .strict();
export type ModelOutput = z.infer<typeof ModelOutput>;

export const Check = z
  .object({ name: z.string(), passed: z.boolean(), detail: z.string() })
  .strict();
export type Check = z.infer<typeof Check>;

export const CaseResult = z
  .object({
    caseId: z.string(),
    capability: z.string(),
    severity: z.enum(['blocking', 'advisory']),
    passed: z.boolean(),
    checks: z.array(Check),
    latencyMs: z.number(),
    costUsd: z.number(),
  })
  .strict();
export type CaseResult = z.infer<typeof CaseResult>;

export const EvalMetrics = z
  .object({
    passRate: z.number(),
    blockingPassRate: z.number(),
    p95LatencyMs: z.number(),
    totalCostUsd: z.number(),
  })
  .strict();

export const EvalReport = z
  .object({
    datasetVersion: z.string(),
    model: z.string(),
    promptVersion: z.string(),
    ranAt: z.string().datetime(),
    metrics: EvalMetrics,
    cases: z.array(CaseResult),
  })
  .strict();
export type EvalReport = z.infer<typeof EvalReport>;
