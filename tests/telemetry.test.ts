import { describe, expect, it } from 'vitest';
import { telemetryEnabled } from '../src/api/telemetry';

describe('telemetry', () => {
  it('is disabled without an OTLP endpoint', () => {
    expect(telemetryEnabled({})).toBe(false);
  });

  it('enables for either OTLP endpoint variable', () => {
    expect(
      telemetryEnabled({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318',
      }),
    ).toBe(true);
    expect(
      telemetryEnabled({
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:4318/v1/traces',
      }),
    ).toBe(true);
  });
});
