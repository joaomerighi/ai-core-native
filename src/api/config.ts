import { z } from 'zod';

const ConfigSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8080),
  AUTH_MODE: z.enum(['dev', 'jwks']).default('dev'),
  JWKS_URL: z.string().url().optional(),
  JWT_ISSUER: z.string().min(1).optional(),
  JWT_AUDIENCE: z.string().min(1).optional(),
  DATABASE_URL: z.string().url().optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const config = ConfigSchema.parse(env);
  if (config.AUTH_MODE === 'jwks' && !config.JWKS_URL) {
    throw new Error('JWKS_URL is required when AUTH_MODE=jwks');
  }
  return config;
}
