#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const rawVersion = process.argv[2];
if (!rawVersion) {
  console.error('usage: release-notes.mjs <version> [--file CHANGELOG.md]');
  process.exit(2);
}
const version = rawVersion.replace(/^v/, '');
const fileIndex = process.argv.indexOf('--file');
const file = fileIndex === -1 ? 'CHANGELOG.md' : process.argv[fileIndex + 1];
const base = version.split('-rc.')[0];
const candidates = new Set([version, `v${version}`, base, `v${base}`]);

const lines = readFileSync(file, 'utf8').split('\n');
const headingPattern = /^## \[([^\]]+)\](?:\s|$)/;
const start = lines.findIndex((line) => {
  const match = headingPattern.exec(line);
  return match !== null && candidates.has(match[1].trim());
});

if (start === -1) {
  console.error(`${file} has no "## [${version}]" (or "## [v${version}]") section`);
  process.exit(1);
}

let end = lines.length;
for (let index = start + 1; index < lines.length; index += 1) {
  if (headingPattern.test(lines[index])) {
    end = index;
    break;
  }
}

const body = lines.slice(start + 1, end).join('\n').trim();
if (!body) {
  console.error(`the ${version} section of ${file} is empty`);
  process.exit(1);
}

const verification = [
  '## Verification status',
  '',
  '- Automated gate: the Linux release job runs `npm run verify` (Prisma generate, lint, typecheck, named contract gates, coverage floors, Vitest, extension conformance, build), the i18n and zh-Hans gates, and the packaged `--smoke` readiness checks. Windows and macOS run the toolchain gate only (Prisma generate, lint, typecheck, build) because the Vitest suite is still Linux-only; every platform smoke-tests its frozen bundle.',
  '- Known unverified paths (manual/on-target, not run by CI): real-provider chat/vision/tool/MCP/calendar flows, upgrades from published older profiles, Wayland hotkey/tray behavior, signed installers/notarization and signed updates. An unrun path is a known gap, never a pass — see `docs/dev/testing.md` and `docs/STATUS.md`.',
].join('\n');

process.stdout.write(`${body}\n\n${verification}\n`);
