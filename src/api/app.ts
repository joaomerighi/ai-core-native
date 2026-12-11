import { createHash } from 'node:crypto';
import { clerkMiddleware } from '@clerk/hono';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  CreateEnrollmentRequest,
  EnrollmentId,
  type ErrorResponse,
} from '../contracts/enrollment';
import { type AppEnv, authMiddleware, clerkUserMiddleware } from './auth';
import type { Config } from './config';
import { createEnrollment, readProgress } from './enrollment-service';
import type { EnrollmentStore } from './enrollment-store';
import { ApiError } from './errors';
import { newId } from './ids';

export interface AppDependencies {
  store: EnrollmentStore;
  config: Config;
}

export function createApp({ store, config }: AppDependencies) {
  const app = new Hono<AppEnv>();

  app.use(
    '*',
    createMiddleware<AppEnv>(async (c, next) => {
      const requestId = newId('req');
      c.set('requestId', requestId);
      c.header('X-Request-Id', requestId);
      await next();
    }),
  );

  app.get('/healthz', (c) => c.json({ status: 'ok' }));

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
              requestId: c.req.header('x-request-id') ?? 'req_unknown',
            },
          },
          413,
        ),
    }),
  );

  if (config.AUTH_MODE === 'clerk') {
    if (!config.CLERK_SECRET_KEY)
      throw new Error('CLERK_SECRET_KEY is required');
    app.use('/v1/*', clerkMiddleware({ secretKey: config.CLERK_SECRET_KEY }));
    app.use('/v1/*', clerkUserMiddleware(store));
  } else {
    app.use('/v1/*', authMiddleware(config));
  }

  app.post('/v1/enrollments', async (c) => {
    const key = c.req.header('idempotency-key');
    if (!key || key.length < 8 || key.length > 64) {
      throw new ApiError(
        'VALIDATION_ERROR',
        'Idempotency-Key header is required (8-64 characters).',
      );
    }

    const raw = await c.req.text();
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
      requestHash: createHash('sha256').update(raw).digest('hex'),
    });

    if (result.status === 201)
      c.header('Location', `/v1/enrollments/${result.body.id}`);
    return c.json(result.body, result.status as ContentfulStatusCode);
  });

  app.get('/v1/enrollments/:enrollmentId/progress', async (c) => {
    const id = EnrollmentId.safeParse(c.req.param('enrollmentId'));
    if (!id.success)
      throw new ApiError('ENROLLMENT_NOT_FOUND', 'Enrollment not found.');

    const result = await readProgress(store, {
      enrollmentId: id.data,
      user: c.get('user'),
    });

    c.header('ETag', result.etag);
    c.header('Cache-Control', 'private, no-cache');
    if (c.req.header('if-none-match') === result.etag) return c.body(null, 304);
    return c.json(result.body, 200);
  });

  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? 'req_unknown';

    if (error instanceof ApiError) {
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
    console.error(
      JSON.stringify({ requestId, name: error.name, message: error.message }),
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
