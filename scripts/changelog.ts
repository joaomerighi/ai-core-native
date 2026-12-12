#!/usr/bin/env tsx
// Renders a changelog from Conventional Commits since a ref. Read-only.
// Usage: npx tsx scripts/changelog.ts [fromRef] [--version X.Y.Z]
import { execFileSync } from 'node:child_process';

export interface Commit {
  sha: string;
  subject: string;
  body: string;
}

export interface Entry {
  type: string;
  scope: string | null;
  subject: string;
  breaking: boolean;
  sha: string;
}

const SECTION: Record<string, string> = {
  feat: 'Added',
  fix: 'Fixed',
  perf: 'Performance',
  security: 'Security',
  refactor: 'Changed',
  docs: 'Documentation',
  chore: 'Maintenance',
  test: 'Tests',
  build: 'Build',
  ci: 'CI',
  style: 'Style',
};

/** Records are separated by \x1e and fields by \x1f in the git format. */
export function parseLog(raw: string): Commit[] {
  return raw
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [sha = '', subject = '', body = ''] = record.split('\x1f');
      return { sha, subject, body };
    })
    .filter((commit) => commit.sha && !/^Merge /.test(commit.subject));
}

export function toEntries(commits: Commit[]): Entry[] {
  const entries: Entry[] = [];
  for (const commit of commits) {
    const match = /^(\w+)(?:\(([^)]+)\))?(!)?: (.+)$/.exec(commit.subject);
    if (!match) {
      entries.push({
        type: 'other',
        scope: null,
        subject: commit.subject,
        breaking: false,
        sha: commit.sha.slice(0, 7),
      });
      continue;
    }
    const [, type = '', scope = null, bang, subject = ''] = match;
    entries.push({
      type,
      scope,
      subject,
      breaking: Boolean(bang) || /(^|\n)BREAKING CHANGE:/.test(commit.body),
      sha: commit.sha.slice(0, 7),
    });
  }
  return entries;
}
export function render(entries: Entry[], version: string): string {
  const lines = [`# ${version}`, ''];
  const breaking = entries.filter((entry) => entry.breaking);
  if (breaking.length) {
    lines.push('## Breaking Changes', '');
    for (const entry of breaking) {
      lines.push(
        `- ${entry.scope ? `**${entry.scope}**: ` : ''}${entry.subject} (${entry.sha})`,
      );
    }
    lines.push('');
  }
  const order = [
    'Added',
    'Fixed',
    'Performance',
    'Security',
    'Changed',
    'Documentation',
    'Maintenance',
    'Tests',
    'Build',
    'CI',
    'Style',
  ];
  for (const section of order) {
    const items = entries.filter(
      (entry) => !entry.breaking && SECTION[entry.type] === section,
    );
    if (!items.length) continue;
    lines.push(`## ${section}`, '');
    for (const entry of items) {
      lines.push(
        `- ${entry.scope ? `**${entry.scope}**: ` : ''}${entry.subject} (${entry.sha})`,
      );
    }
    lines.push('');
  }
  const unknown = entries.filter(
    (entry) => !entry.breaking && !SECTION[entry.type],
  );
  if (unknown.length) {
    lines.push('## Other', '');
    for (const entry of unknown)
      lines.push(`- ${entry.subject} (${entry.sha})`);
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export function parseArgs(args: string[]): { from: string; version: string } {
  const versionIndex = args.indexOf('--version');
  const version =
    versionIndex >= 0 ? (args[versionIndex + 1] ?? 'Unreleased') : 'Unreleased';
  const refIndex = args.findIndex(
    (arg, index) =>
      !arg.startsWith('--') && (versionIndex < 0 || index !== versionIndex + 1),
  );
  return { from: refIndex >= 0 ? (args[refIndex] ?? '') : '', version };
}

function main() {
  const { from, version } = parseArgs(process.argv.slice(2));
  const range = from ? `${from}..HEAD` : 'HEAD';
  const raw = execFileSync(
    'git',
    ['log', range, '--format=%H%x1f%s%x1f%b%x1e'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  process.stdout.write(render(toEntries(parseLog(raw)), version));
}

if (process.argv[1]?.endsWith('changelog.ts')) main();
