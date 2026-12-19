#!/usr/bin/env node
/**
 * Gate Prisma schema ↔ generated SQLite bootstrap drift.
 *
 * `src/main/resources/schema.sql` is generated from prisma/schema.prisma
 * through scripts/generate-schema.mjs. `verify` used to run prisma:generate
 * only, so a schema edit could land with a stale bootstrap DDL and the drift
 * test still passed (both boot paths parsed the same stale file). Regenerate
 * the diff here and compare byte-for-byte; on failure print a compact diff
 * and the regeneration command.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const prismaPkg = require(join(root, 'node_modules', 'prisma', 'package.json'));
const prismaEntry = join(root, 'node_modules', 'prisma', prismaPkg.bin?.prisma ?? 'build/index.js');
const schemaPath = join(root, 'src', 'main', 'resources', 'schema.sql');

const diff = execFileSync(
  process.execPath,
  [prismaEntry, 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script'],
  {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'file:./dev.db' },
  }
);
if (!diff.includes('CREATE TABLE')) {
  console.error('prisma migrate diff produced no SQL — check DATABASE_URL / prisma.config.ts');
  process.exit(1);
}
const generated = execFileSync(process.execPath, [join(root, 'scripts', 'generate-schema.mjs')], {
  cwd: root,
  input: diff,
  encoding: 'utf8',
  maxBuffer: 20 * 1024 * 1024,
});
const current = readFileSync(schemaPath, 'utf8');

if (current === generated) {
  console.log('schema.sql is in sync with prisma/schema.prisma');
  process.exit(0);
}

const currentLines = current.split('\n');
const generatedLines = generated.split('\n');
const max = Math.max(currentLines.length, generatedLines.length);
let printed = 0;
console.error('schema.sql is stale — src/main/resources/schema.sql differs from prisma/schema.prisma');
for (let index = 0; index < max && printed < 40; index += 1) {
  if (currentLines[index] === generatedLines[index]) {
    continue;
  }
  console.error(`  line ${index + 1}:`);
  if (currentLines[index] !== undefined) {
    console.error(`    - ${currentLines[index]}`);
  }
  if (generatedLines[index] !== undefined) {
    console.error(`    + ${generatedLines[index]}`);
  }
  printed += 1;
}
console.error('run `npm run prisma:gensql` and commit src/main/resources/schema.sql');
process.exit(1);
