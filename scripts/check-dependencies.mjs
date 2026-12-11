import { existsSync, readFileSync } from 'node:fs';

const ALLOWED = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'MPL-2.0',
  'Unlicense',
  'CC0-1.0',
  '0BSD',
  'BlueOak-1.0.0',
  'Python-2.0',
]);

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const direct = Object.keys({
  ...pkg.dependencies,
  ...pkg.devDependencies,
}).sort();

// SPDX expressions: OR passes if any part is allowed, AND requires all.
function isAllowed(expression) {
  const cleaned = expression.replace(/[()]/g, ' ').trim();
  if (cleaned.includes(' OR ')) return cleaned.split(' OR ').some(isAllowed);
  if (cleaned.includes(' AND ')) return cleaned.split(' AND ').every(isAllowed);
  return ALLOWED.has(cleaned);
}

let failures = 0;

for (const name of direct) {
  const path = `node_modules/${name}/package.json`;
  if (!existsSync(path)) {
    console.error(`missing install: ${name}`);
    failures += 1;
    continue;
  }
  const meta = JSON.parse(readFileSync(path, 'utf8'));
  const raw = meta.license;
  const license =
    typeof raw === 'string'
      ? raw
      : typeof raw?.type === 'string'
        ? raw.type
        : 'UNKNOWN';
  if (!isAllowed(license)) {
    console.error(`license not allowed: ${name} → ${license}`);
    failures += 1;
  }
}

if (!existsSync('package-lock.json')) {
  console.error('package-lock.json is missing');
  failures += 1;
}

if (failures > 0) {
  console.error(`${failures} dependency check(s) failed.`);
  process.exit(1);
}

console.log(
  `Dependency check passed: ${direct.length} direct dependencies, licenses allowed.`,
);
