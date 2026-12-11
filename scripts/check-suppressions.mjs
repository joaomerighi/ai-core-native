import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const DIRECTIVE =
  /(@ts-(?:ignore|expect-error)|eslint-disable(?:-next-line|-line)?|biome-ignore)/;
const FILES = /\.(ts|tsx|js|mjs|cjs|css|html|md)$/;

const files = execSync('git ls-files -z', { encoding: 'buffer' })
  .toString()
  .split('\0')
  .filter((file) => file && FILES.test(file));

let failures = 0;

for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, index) => {
    if (!DIRECTIVE.test(line)) return;
    const after = line.split(DIRECTIVE)[1] ?? '';
    if (after.trim().length < 8) {
      console.error(`${file}:${index + 1}: suppression without justification`);
      failures += 1;
    }
  });
}

if (failures > 0) {
  console.error(`${failures} unjustified suppression(s).`);
  process.exit(1);
}

console.log('No unjustified suppressions.');
