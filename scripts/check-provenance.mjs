import { existsSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const direct = Object.keys({
  ...pkg.dependencies,
  ...pkg.devDependencies,
}).sort();

let failures = 0;

for (const name of direct) {
  const path = `node_modules/${name}/package.json`;
  if (!existsSync(path)) {
    console.error(`not installed: ${name}`);
    failures += 1;
    continue;
  }

  const meta = JSON.parse(readFileSync(path, 'utf8'));
  const repository =
    typeof meta.repository === 'string'
      ? meta.repository
      : meta.repository?.url;
  const locked = lock.packages?.[`node_modules/${name}`]?.version;

  if (!repository) {
    console.error(`no upstream repository declared: ${name}`);
    failures += 1;
  }
  if (!locked || locked !== meta.version) {
    console.error(
      `lockfile mismatch: ${name} installed ${meta.version}, locked ${locked}`,
    );
    failures += 1;
  }
  if (!meta.license) {
    console.error(`no license declared: ${name}`);
    failures += 1;
  }
}

if (failures > 0) {
  console.error(`${failures} provenance check(s) failed.`);
  process.exit(1);
}

console.log(
  `Provenance check passed: ${direct.length} direct dependencies with repository, license and lockfile version.`,
);
