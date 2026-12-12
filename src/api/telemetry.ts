import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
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
 * Starts tracing. Imported first by the server entry point so HTTP and pg are
 * instrumented before they load. Without an endpoint it is a no-op.
 */
function startTelemetry(
  env: NodeJS.ProcessEnv = process.env,
): NodeSDK | undefined {
  if (!telemetryEnabled(env)) return undefined;
  const sdk = new NodeSDK({
    serviceName: env['OTEL_SERVICE_NAME'] ?? 'core-ai-native-api',
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false },
      }),
    ],
  });
  sdk.start();
  return sdk;
}

export const telemetry = startTelemetry();
