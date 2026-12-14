/** Registered flags. A name not in this list can never be enabled. */
export const FEATURE_FLAGS = ['mentor_hints', 'agent_delegation'] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

/**
 * Parses a comma-separated allowlist. Unknown names fail closed by throwing:
 * a typo must not silently enable or disable a high-impact feature.
 */
export function parseFlags(raw: string | undefined): Set<FeatureFlag> {
  const enabled = new Set<FeatureFlag>();
  for (const value of (raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)) {
    if (!(FEATURE_FLAGS as readonly string[]).includes(value)) {
      throw new Error(`Unknown feature flag: ${value}`);
    }
    enabled.add(value as FeatureFlag);
  }
  return enabled;
}

/** Evaluated per call so emptying FEATURE_FLAGS is an instant kill switch. */
export function isEnabled(
  flag: FeatureFlag,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return parseFlags(env['FEATURE_FLAGS']).has(flag);
}
