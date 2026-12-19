import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunRootGate } from '@main/apps/runRootGate';

let base = '';
let pickedRoot = '';
let grantedRoot = '';
let knownRoot = '';
let unknownRoot = '';

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'da-root-gate-'));
  pickedRoot = join(base, 'picked');
  grantedRoot = join(base, 'granted');
  knownRoot = join(base, 'known');
  unknownRoot = join(base, 'unknown');
  await Promise.all([pickedRoot, grantedRoot, knownRoot, unknownRoot].map((dir) => mkdir(dir)));
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('mini-app run-root authority (DA-016)', () => {
  it('allows only picked, tool-granted or existing-run roots', async () => {
    const gate = createRunRootGate({
      grantedRoots: () => [grantedRoot],
      knownRunRoots: async () => [knownRoot],
    });
    expect(await gate.isAllowed(unknownRoot)).toBe(false);
    expect(await gate.isAllowed(grantedRoot)).toBe(true);
    expect(await gate.isAllowed(knownRoot)).toBe(true);
    await gate.grantPicked(pickedRoot);
    expect(await gate.isAllowed(pickedRoot)).toBe(true);
  });

  it('compares canonical paths so a symlink cannot launder an unapproved root', async () => {
    const gate = createRunRootGate({ grantedRoots: () => [], knownRunRoots: async () => [] });
    const link = join(base, 'launder');
    await symlink(unknownRoot, link, 'dir');
    expect(await gate.isAllowed(link)).toBe(false);
  });
});
