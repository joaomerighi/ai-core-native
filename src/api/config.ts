import { z } from 'zod';
import { parseFlags } from './feature-flags';

const ConfigSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().min(1).optional(),
  AUTH_MODE: z.enum(['dev', 'jwks', 'clerk']).default('dev'),
  JWKS_URL: z.string().url().optional(),
  CLERK_SECRET_KEY: z.string().trim().min(1).optional(),
  CLERK_PUBLISHABLE_KEY: z.string().trim().min(1).optional(),
  RATE_LIMIT_WRITES: z.coerce
    .number()
    .int()
    .positive()
    .max(2147483647)
    .default(30),
  RATE_LIMIT_READS: z.coerce
    .number()
    .int()
    .positive()
    .max(2147483647)
    .default(120),
  RATE_LIMIT_PREAUTH: z.coerce
    .number()
    .int()
    .positive()
    .max(2147483647)
    .default(6000),
  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(86400000)
    .default(60_000),
  REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(2147483647)
    .default(10_000),
  JWT_ISSUER: z.string().min(1).optional(),
  JWT_AUDIENCE: z.string().min(1).optional(),
  DATABASE_URL: z.string().url().optional(),
  FEATURE_FLAGS: z.string().optional(),
  METRICS_TOKEN: z.string().min(16).optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const config = ConfigSchema.parse(env);
  if (config.AUTH_MODE === 'jwks' && !config.JWKS_URL) {
    throw new Error('JWKS_URL is required when AUTH_MODE=jwks');
  }
  if (
    config.AUTH_MODE === 'jwks' &&
    (!config.JWT_ISSUER || !config.JWT_AUDIENCE)
  ) {
    throw new Error(
      'JWT_ISSUER and JWT_AUDIENCE are required when AUTH_MODE=jwks',
    );
  }
  if (config.NODE_ENV === 'production' && config.AUTH_MODE === 'dev') {
    throw new Error(
      'Dev auth is forbidden in production: set AUTH_MODE=clerk or jwks',
    );
  }
  if (config.AUTH_MODE === 'clerk' && !config.CLERK_SECRET_KEY) {
    throw new Error('CLERK_SECRET_KEY is required when AUTH_MODE=clerk');
  }
  if (config.AUTH_MODE === 'clerk' && !config.CLERK_PUBLISHABLE_KEY) {
    throw new Error('CLERK_PUBLISHABLE_KEY is required when AUTH_MODE=clerk');
  }
  parseFlags(config.FEATURE_FLAGS);
  return config;
}
