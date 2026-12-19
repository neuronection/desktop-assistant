#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const workflowDir = join(root, '.github', 'workflows');
const files = readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name));
let failed = false;
const fail = (message) => {
  console.error(message);
  failed = true;
};

for (const file of files) {
  const path = join(workflowDir, file);
  const source = readFileSync(path, 'utf8');
  for (const match of source.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)) {
    const ref = match[1];
    const m = /^([^@]+)@([0-9a-f]{40})$/.exec(ref);
    if (!m) {
      fail(`${file}: action '${ref}' is not pinned to a full commit SHA`);
    }
  }
  if (!/^\s+timeout-minutes:\s*\d+\s*$/m.test(source)) {
    fail(`${file}: no job timeout-minutes found`);
  }
}

const pinPath = join(root, '.github', 'assistant-ui-audit-pin.json');
const pin = JSON.parse(readFileSync(pinPath, 'utf8'));
const scriptPath = join(root, 'scripts', 'assistant-ui-audit-usage.mjs');
const digest = createHash('sha256').update(readFileSync(scriptPath)).digest('hex');
if (digest !== pin.sha256) {
  fail(`scripts/assistant-ui-audit-usage.mjs sha256 ${digest} does not match pin ${pin.sha256}`);
}
const driftWorkflow = readFileSync(join(workflowDir, 'drift-audit.yml'), 'utf8');
if (!driftWorkflow.includes('scripts/assistant-ui-audit-usage.mjs') || driftWorkflow.includes('curl ')) {
  fail('drift-audit.yml must run the vendored pinned script, never curl a branch');
}

if (failed) {
  process.exit(1);
}
console.log(`workflow checks passed (${files.length} workflows, vendored drift script sha256 verified)`);
