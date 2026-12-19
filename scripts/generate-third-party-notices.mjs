#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const lockPath = join(root, 'package-lock.json');
const outputPath = join(root, 'THIRD-PARTY-NOTICES.md');
const check = process.argv.includes('--check');
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const packages = [];

const repositoryUrl = (repo) => {
  if (!repo) return null;
  if (typeof repo === 'string') return repo;
  if (typeof repo === 'object' && typeof repo.url === 'string') {
    return repo.url.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://');
  }
  return null;
};

for (const [key, entry] of Object.entries(lock.packages ?? {})) {
  if (!key.startsWith('node_modules/')) continue;
  if (entry.link) continue;
  const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const dir = join(root, key);
  let meta = {};
  if (existsSync(join(dir, 'package.json'))) {
    try {
      meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    } catch {
      meta = {};
    }
  }
  const version = entry.version ?? meta.version ?? '';
  const license = entry.license ?? meta.license ?? 'UNKNOWN';
  const licenseText = typeof license === 'string' ? license : JSON.stringify(license);
  const repo = repositoryUrl(entry.repository ?? meta.repository);
  const dev = Boolean(entry.dev);
  packages.push({ name, version, license: licenseText, repo, dev });
}

const runtime = packages.filter((pkg) => !pkg.dev).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const development = packages.filter((pkg) => pkg.dev).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

const line = (pkg) =>
  `- \`${pkg.name}@${pkg.version}\` — ${pkg.license}${pkg.repo ? ` — ${pkg.repo}` : ''}`;

const content = `# Third-party notices

Desktop Assistant is licensed under Apache-2.0 (see [LICENSE](LICENSE)). It
bundles third-party open-source packages listed below. Each package remains
under its own license; the license text ships with the installed package and
the package repository is linked for attribution. This inventory is generated
from \`package-lock.json\` by \`scripts/generate-third-party-notices.mjs\` and is
checked by \`npm run verify:notices\`.

- Runtime dependencies: **${runtime.length}**
- Development/tooling dependencies: **${development.length}**
- Deterministic inventory ordered by package name and version (no timestamp).

## Runtime dependencies

${runtime.map(line).join('\n')}

## Development and packaging dependencies

${development.map(line).join('\n')}
`;

if (check) {
  const current = existsSync(outputPath) ? readFileSync(outputPath, 'utf8') : '';
  if (current !== content) {
    console.error('THIRD-PARTY-NOTICES.md is stale — run node scripts/generate-third-party-notices.mjs');
    process.exit(1);
  }
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (pkg.license !== 'Apache-2.0' || !existsSync(join(root, 'LICENSE'))) {
    console.error('package license must be Apache-2.0 with a LICENSE file at the root');
    process.exit(1);
  }
  const builder = JSON.parse(readFileSync(join(root, 'electron-builder.json'), 'utf8'));
  const extras = (builder.extraResources ?? []).map((entry) => (typeof entry === 'string' ? entry : entry.from));
  for (const required of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) {
    if (!extras.includes(required)) {
      console.error(`electron-builder.json extraResources must ship ${required}`);
      process.exit(1);
    }
  }
  const release = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
  for (const asset of ['release/LICENSE', 'release/THIRD-PARTY-NOTICES.md', 'release/sbom.cdx.json']) {
    if (!release.includes(asset)) {
      console.error(`release.yml must publish ${asset}`);
      process.exit(1);
    }
  }
  console.log(`THIRD-PARTY-NOTICES.md is current (${runtime.length} runtime, ${development.length} development packages)`);
} else {
  writeFileSync(outputPath, content);
  console.log(`wrote THIRD-PARTY-NOTICES.md (${runtime.length} runtime, ${development.length} development packages)`);
}
