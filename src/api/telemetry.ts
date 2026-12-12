import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { NodeSDK } from '@opentelemetry/sdk-node';

/** Enabled only when an OTLP endpoint is configured; tests and local runs stay quiet. */
export function telemetryEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(
    env['OTEL_EXPORTER_OTLP_ENDPOINT'] ??
      env['OTEL_EXPORTER_OTLP_TRACES_ENDPOINT'],
  );
}

/**
 * Starts tracing. Loaded as a Node preload (`node --import dist/telemetry.js`)
 * so HTTP and pg are instrumented before the server imports them. Without an
 * endpoint it is a no-op.
 */
export function startTelemetry(
  env: NodeJS.ProcessEnv = process.env,
): NodeSDK | undefined {
  if (!telemetryEnabled(env)) return undefined;
  const sdk = new NodeSDK({
    serviceName: env['OTEL_SERVICE_NAME'] ?? 'core-ai-native-api',
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [new HttpInstrumentation(), new PgInstrumentation()],
  });
  sdk.start();
  return sdk;
}
