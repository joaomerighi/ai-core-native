import { SpanStatusCode } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  ParentBasedSampler,
  type ReadableSpan,
  type SpanExporter,
  TraceIdRatioBasedSampler,
} from '@opentelemetry/sdk-trace';

/** The OTLP endpoint, rejecting plaintext in production. */
export function telemetryEndpoint(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const raw =
    env['OTEL_EXPORTER_OTLP_TRACES_ENDPOINT'] ??
    env['OTEL_EXPORTER_OTLP_ENDPOINT'];
  if (!raw) return undefined;
  if (env['NODE_ENV'] === 'production' && !raw.startsWith('https://')) {
    throw new Error('OTLP endpoint must use HTTPS in production');
  }
  return raw;
}

export function telemetryEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return telemetryEndpoint(env) !== undefined;
}

/** Head sampling ratio; every span is a risk for PII, so the default is low. */
export function sampleRatio(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['OTEL_TRACES_SAMPLE_RATIO'];
  if (raw === undefined) return 0.1;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('OTEL_TRACES_SAMPLE_RATIO must be between 0 and 1');
  }
  return value;
}

/**
 * Removes data the application deliberately keeps out of its logs: SQL text,
 * query parameters, URL query strings and raw database error messages.
 */
export function sanitizeSpan(span: ReadableSpan): ReadableSpan {
  // Mutating in place keeps the span's internal fields intact for the exporter.
  const attributes = span.attributes as Record<string, unknown>;
  for (const key of Object.keys(attributes)) {
    if (
      key === 'db.query.text' ||
      key === 'db.statement' ||
      key.startsWith('db.query.parameter') ||
      key === 'http.target' ||
      key === 'url.query'
    ) {
      delete attributes[key];
      continue;
    }
    if (key === 'url.full' || key === 'http.url') {
      const value = attributes[key];
      if (typeof value === 'string') {
        try {
          const url = new URL(value);
          attributes[key] = `${url.origin}${url.pathname}`;
        } catch {
          delete attributes[key];
        }
      } else {
        delete attributes[key];
      }
    }
  }
  if (span.status.code === SpanStatusCode.ERROR) {
    (span.status as { message?: string }).message = 'ERROR';
  }
  (span as { events: ReadableSpan['events'] }).events = span.events.filter(
    (event) => event.name !== 'exception',
  );
  return span;
}

/** Sanitizes every span before it leaves the process. */
export class SanitizingExporter implements SpanExporter {
  constructor(private readonly inner: SpanExporter) {}

  export(
    spans: Parameters<SpanExporter['export']>[0],
    resultCallback: Parameters<SpanExporter['export']>[1],
  ): void {
    this.inner.export(spans.map(sanitizeSpan), resultCallback);
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush?.() ?? Promise.resolve();
  }
}

/**
 * Starts tracing. Loaded as a Node preload (`node --import dist/telemetry.js`)
 * so HTTP and pg are instrumented before the server imports them.
 */
export function startTelemetry(
  env: NodeJS.ProcessEnv = process.env,
): NodeSDK | undefined {
  if (!telemetryEnabled(env)) return undefined;
  const sdk = new NodeSDK({
    serviceName: env['OTEL_SERVICE_NAME'] ?? 'core-ai-native-api',
    sampler: new ParentBasedSampler({
      root: new TraceIdRatioBasedSampler(sampleRatio(env)),
    }),
    traceExporter: new SanitizingExporter(new OTLPTraceExporter()),
    instrumentations: [new HttpInstrumentation(), new PgInstrumentation()],
  });
  sdk.start();
  return sdk;
}
