import { startTelemetry } from './telemetry';

// Preloaded with `node --import`; the server may exit after draining its pool
// and the SDK flushes on shutdown.
const sdk = startTelemetry();
process.once('SIGTERM', () => void sdk?.shutdown());
process.once('SIGINT', () => void sdk?.shutdown());
