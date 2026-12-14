import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    const result = run(
      'core-ai-native-api',
      'europe-west12',
      'example-revision',
    );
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

  it('executes the exact traffic shift through a fake gcloud', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rollback-'));
    const log = join(dir, 'calls');
    writeFileSync(
      join(dir, 'gcloud'),
      `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${log}"\n`,
      { mode: 0o755 },
    );
    try {
      const result = spawnSync(
        'bash',
        [
          'scripts/rollback.sh',
          'core-ai-native-api',
          'europe-west12',
          'example-revision',
          '--execute',
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            ALLOW_CLOUD_CHANGES: '1',
            PATH: `${dir}:${process.env['PATH'] ?? ''}`,
          },
        },
      );
      expect(result.status).toBe(0);
      expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([
        'run',
        'services',
        'update-traffic',
        'core-ai-native-api',
        '--region',
        'europe-west12',
        '--to-revisions',
        'example-revision=100',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
