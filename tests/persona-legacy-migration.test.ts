import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase } from '@main/db';
import { seedBuiltIns } from '@main/ai/personas/seed';
import { PersonaService } from '@main/services/PersonaService';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => process.cwd() },
}));

const SCHEMA_SQL = await readFile(path.resolve(__dirname, '../src/main/resources/schema.sql'), 'utf8');
const NOW = new Date('2026-12-11T10:00:00.000Z');
const off = { language: 'en', personas: { enabled: false, defaultPersonaId: null } };
const on = { language: 'en', personas: { enabled: true, defaultPersonaId: null } };

let dir: string | null = null;
afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

async function openFresh(): Promise<{ client: PrismaClient; service: PersonaService }> {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-legacy-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  return { client, service: new PersonaService(() => client) };
}

async function conversationWithLegacy(
  client: PrismaClient,
  legacyPrompt: string | null
): Promise<{ id: string; title: string }> {
  return client.conversation.create({
    data: {
      title: 'Legacy chat',
      metadata: legacyPrompt
        ? { systemPrompt: legacyPrompt }
        : {},
      createdAt: NOW,
      updatedAt: NOW,
    },
    select: { id: true, title: true },
  });
}

const ref = (conversation: { id: string; title: string }, legacyPrompt: string | null) => ({
  id: conversation.id,
  title: conversation.title,
  personaId: null,
  personaLocale: null,
  freeTextPrompt: legacyPrompt,
});

describe('plan 87d legacy metadata.systemPrompt (resolution no-op)', () => {
  it('flag off reads the legacy path and never resolves a persona', async () => {
    const { client, service } = await openFresh();
    const conversation = await conversationWithLegacy(client, 'Be extremely terse.');
    const snapshot = await service.resolveForTurn({
      conversation: ref(conversation, 'Be extremely terse.'),
      config: off,
      now: NOW,
    });
    expect(snapshot).toBeNull();
    const row = await client.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(row.metadata).toEqual({ systemPrompt: 'Be extremely terse.' });
    expect(row.personaId).toBeNull();
    expect(row.promptImportedAt).toBeNull();
  });

  it('flag on with legacy text stays on the legacy path; no persona row is created', async () => {
    const { client, service } = await openFresh();
    const before = await client.persona.count();
    const conversation = await conversationWithLegacy(client, '  Keep the old instructions.  ');
    const snapshot = await service.resolveForTurn({
      conversation: ref(conversation, '  Keep the old instructions.  '),
      config: on,
      now: NOW,
    });
    expect(snapshot).toBeNull();
    expect(await client.persona.count()).toBe(before);
    const row = await client.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(row.metadata).toEqual({ systemPrompt: '  Keep the old instructions.  ' });
    expect(row.personaId).toBeNull();
    expect(row.promptImportedAt).toBeNull();
  });

  it('flag on with no legacy text resolves the shared built-in default without a conversation row', async () => {
    const { client, service } = await openFresh();
    const before = await client.persona.count();
    const conversation = await conversationWithLegacy(client, null);
    const snapshot = await service.resolveForTurn({
      conversation: ref(conversation, null),
      config: on,
      now: NOW,
    });
    expect(snapshot?.personaName).toBe('General assistant');
    expect(await client.persona.count()).toBe(before);
    const row = await client.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(row.personaId).toBeNull();
    expect(row.promptImportedAt).toBeNull();
  });

  it('keeps existing imported persona rows readable and read-only', async () => {
    const { client, service } = await openFresh();
    const conversation = await conversationWithLegacy(client, 'Old prompt.');
    const imported = await client.persona.create({
      data: {
        key: 'imported-existing',
        seedKey: null,
        scope: 'user',
        ownerId: 'local',
        name: 'Custom (imported)',
        nameNormalized: 'custom (imported)',
        status: 'published',
        copyable: true,
        importedFromConversationId: conversation.id,
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    const version = await client.personaVersion.create({
      data: {
        personaId: imported.id,
        version: 1,
        promptTemplate: 'Old prompt.',
        contentHash: 'a'.repeat(64),
        publishedAt: NOW,
        createdAt: NOW,
      },
    });
    await client.persona.update({
      where: { id: imported.id },
      data: { currentVersionId: version.id },
    });
    const listed = (await service.list()).find((row) => row.id === imported.id);
    expect(listed?.imported).toBe(true);
    await expect(service.update(imported.id, { name: 'Edited' })).resolves.toEqual({
      ok: false,
      error: 'read_only',
    });
    await expect(service.remove(imported.id)).resolves.toEqual({ ok: false, error: 'read_only' });
  });

  it('renders legacy imported prompts literally despite template syntax and >8 KiB size', async () => {
    const { client, service } = await openFresh();
    const legacyPrompt = [
      'Legacy instructions that predate personas.',
      'Keep literal {{unknown_variable}} and {% block %} and {# comment #}.',
      'A'.repeat(9 * 1024),
    ].join('\n');
    expect(new TextEncoder().encode(legacyPrompt).length).toBeGreaterThan(8 * 1024);
    const conversation = await conversationWithLegacy(client, 'legacy');
    const imported = await client.persona.create({
      data: {
        key: 'imported-legacy-syntax',
        seedKey: null,
        scope: 'user',
        ownerId: 'local',
        name: 'Custom (imported)',
        nameNormalized: 'custom (imported)',
        status: 'published',
        copyable: true,
        importedFromConversationId: conversation.id,
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    const version = await client.personaVersion.create({
      data: {
        personaId: imported.id,
        version: 1,
        promptTemplate: legacyPrompt,
        templateEngine: 'restricted',
        variablesSchema: {},
        contentHash: 'b'.repeat(64),
        publishedAt: NOW,
        createdAt: NOW,
      },
    });
    await client.persona.update({
      where: { id: imported.id },
      data: { currentVersionId: version.id },
    });

    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const snapshot = await service.resolveForTurn({
        conversation: { ...ref(conversation, null), personaId: imported.id },
        config: on,
        now: NOW,
      });
      expect(snapshot?.personaId).toBe(imported.id);
      expect(snapshot?.overlay).toBe(legacyPrompt);
      expect(snapshot?.fallback).toBeNull();
      const events = log.mock.calls.map((call) => String(call[1] ?? ''));
      expect(events.some((line) => line.includes('"type":"selection"'))).toBe(true);
      expect(events.some((line) => line.includes('"type":"fallback"'))).toBe(false);
      expect(events.join('\n')).not.toContain('Legacy instructions');
    } finally {
      log.mockRestore();
    }

    // Flag-off rollback still returns null and leaves the raw path in charge.
    const offSnapshot = await service.resolveForTurn({
      conversation: { ...ref(conversation, null), personaId: imported.id },
      config: off,
      now: NOW,
    });
    expect(offSnapshot).toBeNull();
  });

  it('keeps legacy metadata.systemPrompt conversations on the raw path for tricky prompts', async () => {
    const { client, service } = await openFresh();
    const legacyPrompt = '{{unknown}} {% if x %} {# y #}\n' + 'B'.repeat(9 * 1024);
    const conversation = await conversationWithLegacy(client, legacyPrompt);
    const snapshot = await service.resolveForTurn({
      conversation: ref(conversation, legacyPrompt),
      config: on,
      now: NOW,
    });
    expect(snapshot).toBeNull();
    const row = await client.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(row.metadata).toEqual({ systemPrompt: legacyPrompt });
  });
});
