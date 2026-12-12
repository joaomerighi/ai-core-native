import { describe, expect, it } from 'vitest';
import { parseArgs, parseLog, render, toEntries } from '../scripts/changelog';

const log = [
  ['abc1234567890', 'feat(09.2): sign release images', ''],
  [
    'def1234567890',
    'fix(api)!: reject empty scope claim',
    'BREAKING CHANGE: tokens without scope lose access',
  ],
  ['aaa1234567890', 'security: rotate preview key', ''],
  ['bbb1234567890', 'chore: bump lockfile', ''],
  ['ccc1234567890', 'Merge branch main', ''],
  ['ddd1234567890', 'random commit without convention', ''],
]
  .map(([sha, subject, body]) => `${sha}\x1f${subject}\x1f${body}\x1e`)
  .join('');

describe('changelog', () => {
  it('parses a bare ref, with or without --version', () => {
    expect(parseArgs(['HEAD~2'])).toEqual({
      from: 'HEAD~2',
      version: 'Unreleased',
    });
    expect(parseArgs(['HEAD~2', '--version', '1.0.0'])).toEqual({
      from: 'HEAD~2',
      version: '1.0.0',
    });
    expect(parseArgs(['--version', '1.0.0'])).toEqual({
      from: '',
      version: '1.0.0',
    });
  });

  it('parses git records and drops merges', () => {
    expect(parseLog(log).map((c) => c.sha[0])).toEqual([
      'a',
      'd',
      'a',
      'b',
      'd',
    ]);
  });

  it('groups conventional commits and detects breaking changes', () => {
    const entries = toEntries(parseLog(log));
    expect(entries.find((e) => e.sha === 'def1234')?.breaking).toBe(true);
    expect(entries.find((e) => e.sha === 'abc1234')?.scope).toBe('09.2');
  });

  it('renders sections with breaking changes first', () => {
    const out = render(toEntries(parseLog(log)), 'v1.0.0');
    expect(out.startsWith('# v1.0.0')).toBe(true);
    expect(out.indexOf('## Breaking Changes')).toBeLessThan(
      out.indexOf('## Added'),
    );
    expect(out).toContain('- **09.2**: sign release images (abc1234)');
    expect(out).toContain('## Security');
    expect(out).toContain('## Maintenance');
    expect(out).toContain('## Other');
    expect(out).toContain('random commit without convention');
    expect(out).not.toContain('Merge branch');
  });
});
