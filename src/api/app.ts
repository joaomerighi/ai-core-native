import { createHash, timingSafeEqual } from 'node:crypto';
import { clerkMiddleware } from '@clerk/hono';
import { context, trace } from '@opentelemetry/api';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ZodType } from 'zod';
import {
  CohortEnrollmentsResponse,
  CohortId,
  CreateEnrollmentRequest,
  EnrollmentId,
  type ErrorResponse,
} from '../contracts/enrollment';
import {
  ApproveGateRequest,
  AssessEvidenceRequest,
  SubmitEvidenceRequest,
} from '../contracts/mutations';
import { type AppEnv, authMiddleware, clerkUserMiddleware } from './auth';
import type { Config } from './config';
import {
  approveGate,
  assessEvidence,
  createEnrollment,
  issueCertificate,
  listCohortEnrollments,
  readProgress,
  submitEvidence,
} from './enrollment-service';
import type { EnrollmentStore } from './enrollment-store';
import { ApiError } from './errors';
import { newId } from './ids';
import { metrics, routeLabel } from './metrics';
import { admission, rateLimitMiddleware, type TakeQuota } from './rate-limit';
import { runWithUser } from './request-context';
import { requireScope, requireStaff } from './scopes';
import { securityHeaders } from './security-headers';
import { remainingMs, timeoutMiddleware } from './timeout';

const constantTimeEqual = (left: string, right: string): boolean =>
  timingSafeEqual(
    createHash('sha256').update(left).digest(),
    createHash('sha256').update(right).digest(),
  );

export interface AppDependencies {
  store: EnrollmentStore;
  config: Config;
  quota?: TakeQuota;
}

export function createApp({ store, config, quota }: AppDependencies) {
  if (config.NODE_ENV === 'production' && !quota)
    throw new Error('Shared quotas required');
  const app = new Hono<AppEnv>();

  app.use(
    '*',
    createMiddleware<AppEnv>(async (c, next) => {
      const requestId = newId('req');
      c.set('requestId', requestId);
      c.header('X-Request-Id', requestId);
      const span = trace.getSpan(context.active());
      if (span) c.header('X-Trace-Id', span.spanContext().traceId);
      await next();
    }),
  );

  app.use('*', securityHeaders());
  // RED metrics; route patterns keep the label cardinality bounded.
  app.use(
    '*',
    createMiddleware<AppEnv>(async (c, next) => {
      const started = performance.now();
      try {
        await next();
      } finally {
        const route = routeLabel(c.req.path);
        metrics.inc('http_requests_total', {
          method: c.req.method,
          route,
          status: String(c.res.status),
        });
        metrics.observe(
          'http_request_duration_ms',
          performance.now() - started,
          {
            method: c.req.method,
            route,
          },
        );
      }
    }),
  );
  app.use(
    '*',
    timeoutMiddleware(() => config.REQUEST_TIMEOUT_MS),
  );
  app.use(
    '*',
    admission(config.RATE_LIMIT_PREAUTH, config.RATE_LIMIT_WINDOW_MS, quota),
  );

  app.get('/healthz', (c) => c.json({ status: 'ok' }));

  app.get('/metrics', (c) => {
    if (config.NODE_ENV === 'production' && !config.METRICS_TOKEN) {
      throw new ApiError('NOT_FOUND', 'Route not found.');
    }
    if (
      config.METRICS_TOKEN &&
      !constantTimeEqual(
        c.req.header('authorization') ?? '',
        `Bearer ${config.METRICS_TOKEN}`,
      )
    ) {
      throw new ApiError('UNAUTHENTICATED', 'A metrics token is required.');
    }
    c.header('content-type', 'text/plain; version=0.0.4; charset=utf-8');
    return c.body(metrics.render());
  });

  app.use(
    '/v1/*',
    bodyLimit({
      maxSize: 64 * 1024,
      onError: (c) =>
        c.json(
          {
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Request body exceeds 64 KB.',
              requestId: c.get('requestId') ?? 'req_unknown',
            },
          },
          413,
        ),
    }),
  );

  app.use('/v1/*', async (_, next) => {
    remainingMs();
    await next();
  });
  if (config.AUTH_MODE === 'clerk') {
    if (!config.CLERK_SECRET_KEY)
      throw new Error('CLERK_SECRET_KEY is required');
    if (!config.CLERK_PUBLISHABLE_KEY)
      throw new Error('CLERK_PUBLISHABLE_KEY is required');
    app.use(
      '/v1/*',
      clerkMiddleware({
        secretKey: config.CLERK_SECRET_KEY,
        publishableKey: config.CLERK_PUBLISHABLE_KEY,
      }),
    );
    app.use('/v1/*', clerkUserMiddleware(store));
  } else {
    app.use('/v1/*', authMiddleware(config));
  }

  // Expose the authenticated user to the store so it can switch to the RLS role.
  app.use('/v1/*', (c, next) => runWithUser(c.get('user').userId, next));

  app.use(
    '/v1/*',
    rateLimitMiddleware(
      {
        writes: config.RATE_LIMIT_WRITES,
        reads: config.RATE_LIMIT_READS,
        windowMs: config.RATE_LIMIT_WINDOW_MS,
      },
      quota,
    ),
  );

  const requestHash = (c: Context<AppEnv>, raw: string): string =>
    createHash('sha256')
      .update(`${c.req.method} ${c.req.path} ${raw}`)
      .digest('hex');

  const readBody = async <T>(c: Context<AppEnv>, schema: ZodType<T>) => {
    const raw = await c.req.text();
    remainingMs();
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new ApiError('MALFORMED_JSON', 'Request body is not valid JSON.');
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new ApiError('VALIDATION_ERROR', 'Invalid request body.', {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return {
      data: parsed.data,
      requestHash: requestHash(c, raw),
    };
  };

  const idempotencyKey = (c: Context<AppEnv>): string => {
    const key = c.req.header('idempotency-key');
    if (!key || key.length < 8 || key.length > 64) {
      throw new ApiError(
        'VALIDATION_ERROR',
        'Idempotency-Key header is required (8-64 characters).',
      );
    }
    return key;
  };

  app.post('/v1/enrollments', requireScope('enrollment:write'), async (c) => {
    const key = c.req.header('idempotency-key');
    if (!key || key.length < 8 || key.length > 64) {
      throw new ApiError(
        'VALIDATION_ERROR',
        'Idempotency-Key header is required (8-64 characters).',
      );
    }

    const raw = await c.req.text();
    remainingMs();
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new ApiError('MALFORMED_JSON', 'Request body is not valid JSON.');
    }

    const parsed = CreateEnrollmentRequest.safeParse(json);
    if (!parsed.success) {
      throw new ApiError('VALIDATION_ERROR', 'Invalid request body.', {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const user = c.get('user');
    const result = await createEnrollment(store, {
      studentId: user.userId,
      cohortId: parsed.data.cohortId,
      idempotencyKey: key,
      requestHash: requestHash(c, raw),
    });

    if (result.status === 201)
      c.header('Location', `/v1/enrollments/${result.body.id}`);
    return c.json(result.body, result.status as ContentfulStatusCode);
  });

  app.get(
    '/v1/cohorts/:cohortId/enrollments',
    requireScope('enrollment:read'),
    requireStaff,
    async (c) => {
      const cohortId = CohortId.safeParse(c.req.param('cohortId'));
      if (!cohortId.success)
        throw new ApiError('COHORT_NOT_FOUND', 'Cohort not found.');
      const rawLimit = c.req.query('limit') ?? '20';
      if (!/^[1-9][0-9]{0,2}$/.test(rawLimit) || Number(rawLimit) > 100) {
        throw new ApiError('VALIDATION_ERROR', 'limit must be 1-100.');
      }
      const result = await listCohortEnrollments(store, {
        cohortId: cohortId.data,
        limit: Number(rawLimit),
      });
      return c.json(
        CohortEnrollmentsResponse.parse({
          items: result.items.map((item) => ({
            ...item,
            startedAt: item.startedAt,
          })),
          hasMore: result.hasMore,
        }),
      );
    },
  );

  app.get(
    '/v1/enrollments/:enrollmentId/progress',
    requireScope('enrollment:read'),
    async (c) => {
      const id = EnrollmentId.safeParse(c.req.param('enrollmentId'));
      if (!id.success)
        throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');

      const result = await readProgress(store, {
        enrollmentId: id.data,
        user: c.get('user'),
      });

      c.header('ETag', result.etag);
      c.header('Cache-Control', 'private, no-cache');
      if (c.req.header('if-none-match') === result.etag)
        return c.body(null, 304);
      return c.json(result.body, 200);
    },
  );

  app.post('/v1/evidence', requireScope('enrollment:write'), async (c) => {
    const key = idempotencyKey(c);
    const { data, requestHash } = await readBody(c, SubmitEvidenceRequest);
    const result = await submitEvidence(store, {
      studentId: c.get('user').userId,
      request: data,
      idempotencyKey: key,
      requestHash,
    });
    return c.json(result.body, result.status as ContentfulStatusCode);
  });

  app.post(
    '/v1/evidence/:evidenceId/assessments',
    requireScope('assessment:write'),
    requireStaff,
    async (c) => {
      const key = idempotencyKey(c);
      const evidenceId = c.req.param('evidenceId');
      if (!/^evd_[0-9A-HJKMNP-TV-Z]{26}$/.test(evidenceId)) {
        throw new ApiError('EVIDENCE_NOT_FOUND', 'Evidence not found.');
      }
      const { data, requestHash } = await readBody(c, AssessEvidenceRequest);
      const result = await assessEvidence(store, {
        staffId: c.get('user').userId,
        staffRole: c.get('user').role,
        evidenceId,
        request: data,
        idempotencyKey: key,
        requestHash,
      });
      return c.json(result.body, result.status as ContentfulStatusCode);
    },
  );

  app.post(
    '/v1/enrollments/:enrollmentId/gates/:missionId/approve',
    requireScope('assessment:write'),
    requireStaff,
    async (c) => {
      const key = idempotencyKey(c);
      const enrollmentId = EnrollmentId.safeParse(c.req.param('enrollmentId'));
      if (!enrollmentId.success) {
        throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
      }
      const missionId = c.req.param('missionId');
      if (!/^[a-z0-9][a-z0-9_]*$/.test(missionId)) {
        throw new ApiError('MISSION_NOT_IN_VERSION', 'Mission not found.');
      }
      const { data, requestHash } = await readBody(c, ApproveGateRequest);
      const result = await approveGate(store, {
        staffId: c.get('user').userId,
        staffRole: c.get('user').role,
        enrollmentId: enrollmentId.data,
        missionId,
        request: data,
        idempotencyKey: key,
        requestHash,
      });
      return c.json(result.body, result.status as ContentfulStatusCode);
    },
  );

  app.post(
    '/v1/enrollments/:enrollmentId/certificate',
    requireScope('enrollment:write'),
    async (c) => {
      const key = idempotencyKey(c);
      const enrollmentId = EnrollmentId.safeParse(c.req.param('enrollmentId'));
      if (!enrollmentId.success) {
        throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
      }
      const raw = await c.req.text();
      remainingMs();
      const fingerprint = requestHash(c, raw);
      const user = c.get('user');
      const result = await issueCertificate(store, {
        callerId: user.userId,
        callerRole: user.role,
        enrollmentId: enrollmentId.data,
        idempotencyKey: key,
        requestHash: fingerprint,
      });
      return c.json(result.body, result.status as ContentfulStatusCode);
    },
  );

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found.',
          requestId: c.get('requestId') ?? 'req_unknown',
        },
      },
      404,
    ),
  );

  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? 'req_unknown';

    if (error instanceof ApiError) {
      const retryAfter = error.details?.['retryAfterSeconds'];
      if (typeof retryAfter === 'number')
        c.header('Retry-After', String(retryAfter));
      const body: ErrorResponse = {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
          requestId,
        },
      };
      return c.json(body, error.status as ContentfulStatusCode);
    }

    // Log without PII or tokens.
    // No message: it can embed SQL parameters or PII.
    console.error(
      JSON.stringify({
        requestId,
        name: error.name,
        code: (error as { code?: string }).code ?? 'UNKNOWN',
      }),
    );
    const body: ErrorResponse = {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        requestId,
      },
    };
    return c.json(body, 500);
  });

  return app;
}
