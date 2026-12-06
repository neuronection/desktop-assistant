import { describe, it, expect, afterAll, afterEach, beforeEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { PrismaClient } from 'generated/prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import { memorySaveTool } from '@main/ai/tools/native/memory-save';
import { memorySearchTool } from '@main/ai/tools/native/memory-search';
import { memoryListTool } from '@main/ai/tools/native/memory-list';
import { memoryForgetTool } from '@main/ai/tools/native/memory-forget';
import { NATIVE_TOOL_CATALOG } from '@main/ai/tools/native';
import { setMemoryClientProvider } from '@main/services/MemoryService';
import type { NativeToolDefinition } from '@main/ai/tools/types';
import { resetLocaleForTests, setLocale } from '@shared/i18n';
import { interpolate, pluralize } from '@shared/constants/text';
import de from '@shared/i18n/dictionaries/de.json';

let dataDir: string;
let client: PrismaClient;

beforeEach(async () => {
  await setLocale('de');
});

afterEach(() => {
  resetLocaleForTests();
});

afterAll(async () => {
  if (client) {
    await client.$disconnect();
  }
  if (dataDir) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

const CREATE_MEMORY = `CREATE TABLE IF NOT EXISTS "Memory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "content" TEXT NOT NULL,
  "tags" JSONB,
  "source" TEXT NOT NULL,
  "conversationId" TEXT,
  "mergedFrom" JSONB,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "Memory_updatedAt_idx" ON "Memory"("updatedAt");`;

const byName = (name: string): NativeToolDefinition<never> => {
  const def = NATIVE_TOOL_CATALOG.find((tool) => tool.name === name);
  if (!def) {
    throw new Error(`Tool ${name} missing from catalog`);
  }
  return def as unknown as NativeToolDefinition<never>;
};

describe('memory tools', () => {
  it('registers the four memory tools with the memory category', () => {
    expect(byName('memory_save').risk).toBe('state-changing');
    expect(byName('memory_search').risk).toBe('read-only');
    expect(byName('memory_list').risk).toBe('read-only');
    expect(byName('memory_forget').risk).toBe('state-changing');
    for (const name of ['memory_save', 'memory_search', 'memory_list', 'memory_forget']) {
      expect((byName(name) as unknown as { category: string }).category).toBe('memory');
    }
  });

  it('save/search/list/forget round-trip through the service', async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'da-memory-tools-'));
    client = new PrismaClient({ adapter: new PrismaLibSql({ url: `file:${join(dataDir, 'mem.db')}` }) });
    await client.$connect();
    for (const statement of CREATE_MEMORY.split(';').filter((part) => part.trim())) {
      await client.$executeRawUnsafe(statement);
    }
    setMemoryClientProvider(() => client);

    const wordOne = pluralize(1, de.MEMORY_ONE, de.MEMORY_MANY);
    expect(await memorySaveTool.exec({ content: 'Deploy user is admin' }, {})).toBe(de.MEMORY_SAVE_REMEMBERED);
    expect(await memorySaveTool.exec({ content: 'Deploy user is admin' }, {})).toBe(de.MEMORY_SAVE_MERGED);

    const searched = (await memorySearchTool.exec({ query: 'deploy admin' }, {})) as string;
    expect(searched).toContain(interpolate(de.MEMORY_SEARCH_RESULT, { count: 1, word: wordOne }));
    expect(searched).toContain('Deploy user is admin');
    expect(await memorySearchTool.exec({ query: 'nothing matches this' }, {})).toBe(de.MEMORY_SEARCH_EMPTY);

    const listed = (await memoryListTool.exec({}, {})) as string;
    expect(listed).toContain(interpolate(de.MEMORY_LIST_RESULT, { count: 1, word: wordOne }));
    expect(await memoryListTool.exec({ limit: 5 }, {})).toContain('Deploy user is admin');

    const id = searched.match(/\[([^\]]+)\]/)?.[1] ?? '';
    expect(await memoryForgetTool.exec({ id }, {})).toBe(de.MEMORY_FORGET_DONE);
    expect(await memoryForgetTool.exec({ content: 'Deploy user is admin' }, {})).toBe(de.MEMORY_FORGET_NONE);
    expect(await memoryForgetTool.exec({ content: 'missing memory' }, {})).toBe(de.MEMORY_FORGET_NONE);
  });

  it('summarizes calls for approval cards', () => {
    const saveSummary = memorySaveTool.summarize({ content: 'Deploy user is admin', tags: undefined });
    expect(saveSummary).toContain('Deploy user is admin');
    expect(saveSummary).toContain(de.MEMORY_SAVE_SUMMARY.split('{content}')[0].trim());
    expect(memorySearchTool.summarize({ query: 'deploy' })).toContain(
      de.MEMORY_SEARCH_SUMMARY.split('{query}')[0].trim()
    );
    expect(memoryListTool.summarize({})).toBe(de.MEMORY_LIST_SUMMARY);
    expect(memoryForgetTool.summarize({ content: 'Deploy user is admin' })).toContain('Deploy user');
  });
});
