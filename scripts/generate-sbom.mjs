#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const outIndex = process.argv.indexOf('--out');
const out = outIndex === -1 ? null : process.argv[outIndex + 1];
const packages = [];

for (const [key, entry] of Object.entries(lock.packages ?? {})) {
  if (!key.startsWith('node_modules/') || entry.link) continue;
  const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  let meta = {};
  const dir = join(root, key);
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
  packages.push({
    type: 'library',
    name,
    version,
    purl: `pkg:npm/${encodeURIComponent(name)}@${encodeURIComponent(version)}`,
    licenses: [{ license: { name: licenseText } }],
    scope: entry.dev ? 'optional' : 'required',
  });
}

const sbom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  version: 1,
  metadata: {
    component: {
      type: 'application',
      name: 'desktop-assistant',
      version: JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version,
      licenses: [{ license: { id: 'Apache-2.0' } }],
    },
    tools: [{ vendor: 'Neuronection', name: 'scripts/generate-sbom.mjs' }],
  },
  components: packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)),
};
const text = JSON.stringify(sbom, null, 2) + '\n';
if (out) {
  writeFileSync(out, text);
  console.log(`wrote ${out} (${sbom.components.length} components)`);
} else {
  process.stdout.write(text);
}
