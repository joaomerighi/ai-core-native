import { SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { describe, expect, it } from 'vitest';
import {
  sampleRatio,
  sanitizeSpan,
  telemetryEnabled,
  telemetryEndpoint,
} from '../src/api/telemetry';

const span = (overrides: Partial<ReadableSpan> = {}): ReadableSpan =>
  ({
    name: 'SELECT',
    attributes: {
      'db.query.text': 'SELECT email FROM users WHERE id = $1',
      'db.query.parameter.0': 'usr_secret',
      'url.full': 'https://api.example/v1/progress?token=secret',
      'http.request.method': 'GET',
      'db.system': 'postgresql',
    },
    status: {
      code: SpanStatusCode.ERROR,
      message: 'password authentication failed for user "joao"',
    },
    events: [
      {
        name: 'exception',
        attributes: { 'exception.message': 'boom' },
        time: [0, 0],
      },
    ],
    ...overrides,
  }) as ReadableSpan;

describe('telemetry safety', () => {
  it('is disabled without an endpoint', () => {
    expect(telemetryEnabled({})).toBe(false);
    expect(telemetryEndpoint({})).toBeUndefined();
  });

  it('rejects a plaintext endpoint in production only', () => {
    const http = { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318' };
    expect(telemetryEnabled(http)).toBe(true);
    expect(() =>
      telemetryEndpoint({ ...http, NODE_ENV: 'production' }),
    ).toThrow(/HTTPS/);
    expect(
      telemetryEndpoint({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'https://collector',
        NODE_ENV: 'production',
      }),
    ).toBe('https://collector');
  });

  it('defaults and validates the sampling ratio', () => {
    expect(sampleRatio({})).toBe(0.1);
    expect(sampleRatio({ OTEL_TRACES_SAMPLE_RATIO: '0' })).toBe(0);
    expect(() => sampleRatio({ OTEL_TRACES_SAMPLE_RATIO: '2' })).toThrow();
    expect(() =>
      sampleRatio({ OTEL_TRACES_SAMPLE_RATIO: 'not-a-number' }),
    ).toThrow();
  });

  it('strips SQL text, parameters, URL queries and raw error messages', () => {
    const clean = sanitizeSpan(span());
    expect(clean.attributes['db.query.text']).toBeUndefined();
    expect(clean.attributes['db.query.parameter.0']).toBeUndefined();
    expect(clean.attributes['url.full']).toBe(
      'https://api.example/v1/progress',
    );
    expect(clean.attributes['http.request.method']).toBe('GET');
    expect(clean.attributes['db.system']).toBe('postgresql');
    expect(clean.status.message).toBe('ERROR');
    expect(clean.events).toHaveLength(0);
  });
});
