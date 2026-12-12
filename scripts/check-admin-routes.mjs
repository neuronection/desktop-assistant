#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'contracts', 'admin-routes.json');

function findGenerator() {
  if (process.env.DEV_ADMIN_ROUTES_GENERATOR) {
    return process.env.DEV_ADMIN_ROUTES_GENERATOR;
  }
  let dir = root;
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = join(dir, 'dev', 'scripts', 'generate-admin-routes.py');
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return null;
}

function fail(message) {
  console.error(`admin-routes: ${message}`);
  process.exit(1);
}

const generator = findGenerator();
if (generator) {
  const result = spawnSync(
    'python3',
    [generator, '--check', '--product', 'desktop-assistant', '--repo-root', root],
    { stdio: 'inherit' },
  );
  if (!result.error) {
    process.exit(result.status ?? 1);
  }
  console.warn(`admin-routes: ${generator} not runnable (${result.error.message}); using the local canonical check`);
}

const raw = readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(raw);
if (manifest.schema !== 1) {
  fail('schema must be 1');
}
if (manifest.product !== 'desktop-assistant') {
  fail(`product must be "desktop-assistant", got ${JSON.stringify(manifest.product)}`);
}
if (manifest.generated_by !== 'scripts/generate-admin-routes.py') {
  fail(`generated_by must be "scripts/generate-admin-routes.py", got ${JSON.stringify(manifest.generated_by)}`);
}
if (!Array.isArray(manifest.routes) || manifest.routes.length !== 0) {
  fail('desktop routes must be an empty array');
}
const sorted = Object.fromEntries(
  Object.entries(manifest).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
);
const canonical = `${JSON.stringify(sorted, null, 2)}\n`;
if (raw !== canonical) {
  fail('manifest must use sorted keys, 2-space JSON and a trailing newline');
}
console.log('admin-routes: OK (desktop empty manifest; dev generator not found)');
