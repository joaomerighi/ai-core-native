import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const env = { ...process.env };
delete env['ALLOW_CLOUD_CHANGES'];

const run = (...args: string[]) =>
  spawnSync('bash', ['scripts/rollback.sh', ...args], {
    encoding: 'utf8',
    env,
  });

describe('rollback script', () => {
  it('only prints the gcloud command in dry-run mode', () => {
    const result = run('core-ai-native-api', 'us-central1', 'example-revision');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('DRY RUN');
    expect(result.stdout).toContain('--to-revisions example-revision=100');
  });

  it('rejects malformed arguments before any command', () => {
    const result = run('Bad_Service', 'us-central1', 'rev');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Invalid service name');
  });

  it('refuses to execute without the explicit production allowance', () => {
    const result = run('core-ai-native-api', 'us-central1', 'rev', '--execute');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('ALLOW_CLOUD_CHANGES=1');
  });
});
