import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import {
  CreateEnrollmentRequest,
  EnrollmentResponse,
  ERROR_STATUS,
  ErrorCode,
  ErrorResponse,
  ProgressResponse,
} from '../src/contracts/enrollment';

const specPath = fileURLToPath(
  new URL('../docs/specs/openapi.yaml', import.meta.url),
);
const doc = YAML.parse(readFileSync(specPath, 'utf8'));

// Resolves local #/components/... references in the parsed document.
const resolve = (node: unknown): unknown => {
  if (node && typeof node === 'object' && '$ref' in node) {
    const path = String((node as { $ref: string }).$ref)
      .replace(/^#\//, '')
      .split('/');
    return path.reduce<unknown>(
      (acc, key) => (acc as Record<string, unknown> | undefined)?.[key],
      doc,
    );
  }
  return node;
};

const examples = (node: unknown): unknown[] => {
  const resolved = resolve(node) as
    | { examples?: Record<string, { value: unknown }> }
    | undefined;
  return Object.values(resolved?.examples ?? {}).map(
    (example) => example.value,
  );
};

// A response object holds its examples under content['application/json'].
const responseExamples = (response: unknown): unknown[] => {
  const resolved = resolve(response) as
    | {
        content?: Record<
          string,
          { examples?: Record<string, { value: unknown }> }
        >;
      }
    | undefined;
  return examples(resolved?.content?.['application/json']);
};

describe('OpenAPI examples match the Zod contracts', () => {
  it('validates create-enrollment request examples', () => {
    const values = examples(
      doc.paths['/v1/enrollments'].post.requestBody.content['application/json'],
    );
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) {
      expect(CreateEnrollmentRequest.safeParse(value).success).toBe(true);
    }
  });

  it('validates 201 enrollment examples', () => {
    const values = responseExamples(
      doc.paths['/v1/enrollments'].post.responses['201'],
    );
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) {
      expect(EnrollmentResponse.safeParse(value).success).toBe(true);
    }
  });

  it('validates 200 progress examples', () => {
    const values = responseExamples(
      doc.paths['/v1/enrollments/{enrollmentId}/progress'].get.responses['200'],
    );
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) {
      expect(ProgressResponse.safeParse(value).success).toBe(true);
    }
  });

  it('validates error examples and their documented status', () => {
    const expected: Record<string, number> = {
      BadRequest: 400,
      Unauthorized: 401,
      Forbidden: 403,
      CohortNotFound: 404,
      EnrollmentNotFound: 404,
      Conflict: 409,
      UnprocessableEntity: 422,
      TooManyRequests: 429,
      InternalServerError: 500,
    };

    for (const [name, status] of Object.entries(expected)) {
      const values = responseExamples(doc.components.responses[name]);
      expect(values.length, name).toBeGreaterThan(0);
      for (const value of values) {
        const parsed = ErrorResponse.safeParse(value);
        expect(parsed.success, name).toBe(true);
        if (parsed.success) {
          expect(
            ERROR_STATUS[parsed.data.error.code],
            `${name}:${parsed.data.error.code}`,
          ).toBe(status);
        }
      }
    }
  });

  it('keeps the OpenAPI error enum in sync with the Zod contract', () => {
    const openapiCodes = doc.components.schemas.ErrorCode.enum as string[];
    expect([...openapiCodes].sort()).toEqual([...ErrorCode.options].sort());
  });
});
