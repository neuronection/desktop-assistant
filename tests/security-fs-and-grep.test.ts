import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileTool } from '@main/ai/tools/native/read-file';
import { fileWriteTool } from '@main/ai/tools/native/file-write';
import { fileCreateTool } from '@main/ai/tools/native/file-create';
import { fileMoveTool } from '@main/ai/tools/native/file-move';
import { fileDeleteTool } from '@main/ai/tools/native/file-delete';
import { listDirTool } from '@main/ai/tools/native/list-dir';
import { openPathTool } from '@main/ai/tools/native/open-path';
import { findFilesTool, grepFilesTool } from '@main/ai/tools/native/file-search';

let root = '';
let outside = '';

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'da-confine-root-'));
  outside = await mkdtemp(join(tmpdir(), 'da-confine-outside-'));
  await writeFile(join(root, 'notes.txt'), 'safe notes', 'utf-8');
  await writeFile(join(outside, 'secret.txt'), 'TOP SECRET VALUE', 'utf-8');
  await symlink(join(outside, 'secret.txt'), join(root, 'link-file.txt'));
  await symlink(outside, join(root, 'link-dir'), 'dir');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const ctx = (grantedRoots: string[]) => ({ grantedRoots });

describe('realpath/symlink confinement for file tools (DA-014)', () => {
  it('refuses reading a symlinked file or directory that points outside the root', async () => {
    expect(await readFileTool.exec({ path: join(root, 'link-file.txt') }, ctx([root]))).not.toContain('TOP SECRET');
    expect(await readFileTool.exec({ path: join(root, 'link-file.txt') }, ctx([root]))).toMatch(/^Error:/);
    expect(await listDirTool.exec({ path: join(root, 'link-dir') }, ctx([root]))).toMatch(/^Error:/);
  });

  it('refuses writing, creating, moving or deleting through symlinks', async () => {
    expect(await fileWriteTool.exec({ path: join(root, 'link-file.txt'), content: 'PWNED' }, ctx([root]))).toMatch(/^Error:/);
    expect(await readFile(join(outside, 'secret.txt'), 'utf-8')).toBe('TOP SECRET VALUE');

    expect(await fileCreateTool.exec({ path: join(root, 'link-dir', 'new.txt'), content: 'PWNED' }, ctx([root]))).toMatch(/^Error:/);
    await expect(stat(join(outside, 'new.txt'))).rejects.toThrow();

    expect(await fileMoveTool.exec({ from: join(root, 'notes.txt'), to: join(root, 'link-dir', 'moved.txt') }, ctx([root]))).toMatch(/^Error:/);
    expect(await stat(join(root, 'notes.txt'))).toBeTruthy();

    expect(await fileDeleteTool.exec({ path: join(root, 'link-file.txt') }, ctx([root]))).toMatch(/^Error:/);
    expect(await readFile(join(outside, 'secret.txt'), 'utf-8')).toBe('TOP SECRET VALUE');

    expect(await openPathTool.exec({ path: join(root, 'link-file.txt') }, ctx([root]))).toContain('symbolic');
  });

  it('still allows normal paths inside the granted root', async () => {
    expect(await readFileTool.exec({ path: join(root, 'notes.txt') }, ctx([root]))).toContain('safe notes');
  });

  it('refuses a search root that is a symlink escaping the grant', async () => {
    expect(await findFilesTool.exec({ pattern: '*', root: join(root, 'link-dir') }, ctx([root]))).toMatch(/^Error:/);
    expect(await grepFilesTool.exec({ pattern: 'TOP SECRET', root: join(root, 'link-dir') }, ctx([root]))).toMatch(/^Error:/);
  });
});

describe('grep_files worker isolation and caps (DA-015)', () => {
  it('rejects overlong patterns/globs at the schema boundary', () => {
    expect(grepFilesTool.schema.safeParse({ pattern: 'a'.repeat(513) }).success).toBe(false);
    expect(grepFilesTool.schema.safeParse({ pattern: 'a', glob: 'a'.repeat(257) }).success).toBe(false);
  });

  it('terminates a catastrophic regex in the worker without blocking the main thread', async () => {
    const evil = join(root, 'evil.txt');
    await writeFile(evil, `${'a'.repeat(34)}!`, 'utf-8');
    const started = Date.now();
    const result = await grepFilesTool.exec({ pattern: '(a+)+$', caseSensitive: true }, ctx([root]));
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(result).toMatch(/^Error:/);
    expect(result).toContain('timed out');
  });

  it('respects an already-aborted signal between files', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await grepFilesTool.exec({ pattern: 'safe' }, { grantedRoots: [root], signal: controller.signal });
    expect(result).toContain('No matches');
  });
});
