import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { assertNoRegression, type ModelUnderTest, runEvals } from './runner';
import { EvalCase, EvalReport } from './types';

const datasetText = readFileSync(
  new URL('./dataset.jsonl', import.meta.url),
  'utf8',
);
const datasetVersion = `sha256:${createHash('sha256').update(datasetText).digest('hex').slice(0, 12)}`;
const cases = datasetText
  .split('\n')
  .filter((line) => line.trim().length > 0)
  .map((line) => EvalCase.parse(JSON.parse(line)));

const baseUrl = process.env['EVAL_MODEL_BASE_URL'];
const apiKey = process.env['EVAL_MODEL_API_KEY'];
const modelName = process.env['EVAL_MODEL'] ?? 'unknown';

if (!baseUrl || !apiKey) {
  console.log(
    'SKIP: no AI provider configured (EVAL_MODEL_BASE_URL / EVAL_MODEL_API_KEY). The harness is ready.',
  );
  // A skip is not a pass: wrappers must see a non-zero code.
  process.exit(2);
}

const ChatResponse = z
  .object({
    choices: z
      .array(
        z.object({ message: z.object({ content: z.string().optional() }) }),
      )
      .min(1),
    usage: z.object({ total_tokens: z.number().optional() }).optional(),
  })
  .passthrough();

const pricePer1kTokens = Number(process.env['EVAL_COST_PER_1K_TOKENS'] ?? 0);

const model: ModelUnderTest = {
  name: modelName,
  promptVersion: process.env['EVAL_PROMPT_VERSION'] ?? 'v1',
  run: async ({ prompt, context }) => {
    const started = performance.now();
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model: modelName,
        messages: [
          ...(context ? [{ role: 'system', content: context }] : []),
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!response.ok) throw new Error(`Model call failed: ${response.status}`);
    const payload = ChatResponse.parse(await response.json());
    return {
      text: payload.choices[0]?.message.content ?? '',
      latencyMs: performance.now() - started,
      costUsd: ((payload.usage?.total_tokens ?? 0) / 1000) * pricePer1kTokens,
    };
  },
};

const report = await runEvals(model, cases, datasetVersion);
console.log(JSON.stringify(report.metrics, null, 2));

const reportsDir = new URL('./reports/', import.meta.url);
mkdirSync(reportsDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
writeFileSync(
  new URL(`${stamp}.json`, reportsDir),
  `${JSON.stringify(report, null, 2)}\n`,
);
console.log(`Report written: evals/reports/${stamp}.json`);

const baselinePath = process.env['EVAL_BASELINE'];
if (baselinePath) {
  const baseline = EvalReport.parse(
    JSON.parse(readFileSync(baselinePath, 'utf8')),
  );
  assertNoRegression(report, baseline);
  console.log('No regression against the baseline.');
}
