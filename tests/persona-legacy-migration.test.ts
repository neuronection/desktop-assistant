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

describe('plan 87d legacy metadata.systemPrompt (T2 resolution no-op)', () => {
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
});

describe('plan 87d legacy prompt import (T3)', () => {
  it('imports once into a private read-only “Custom (imported)” persona and keeps the legacy text readable', async () => {
    const { client, service } = await openFresh();
    const legacy = '  Use the old custom instructions.\nKeep this line.  ';
    const conversation = await conversationWithLegacy(client, legacy);
    const result = await service.ensureConversationPersona(conversation.id, on, NOW);
    expect(result.imported).toBe(true);
    expect(result.personaId).toBeTruthy();
    expect(result.promptImportedAt).toBe(NOW.toISOString());

    const persona = await client.persona.findUniqueOrThrow({
      where: { id: result.personaId! },
      include: { versions: true },
    });
    expect(persona.scope).toBe('user');
    expect(persona.ownerId).toBe('local');
    expect(persona.name).toBe('Custom (imported)');
    expect(persona.importedFromConversationId).toBe(conversation.id);
    expect(persona.versions).toHaveLength(1);
    expect(persona.versions[0].promptTemplate).toBe(legacy);
    expect(persona.currentVersionId).toBe(persona.versions[0].id);

    const row = await client.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(row.personaId).toBe(persona.id);
    expect(row.promptImportedAt).toEqual(NOW);
    // The metadata copy is still readable and unchanged.
    expect(row.metadata).toEqual({ systemPrompt: legacy });

    // Read-only until the explicit cleanup release.
    await expect(service.update(persona.id, { name: 'Edited' })).resolves.toEqual({
      ok: false,
      error: 'read_only',
    });
    await expect(service.remove(persona.id)).resolves.toEqual({ ok: false, error: 'read_only' });
  });

  it('is idempotent: repeated calls create no second persona or version', async () => {
    const { client, service } = await openFresh();
    const before = await client.persona.count();
    const conversation = await conversationWithLegacy(client, 'One prompt.');
    const first = await service.ensureConversationPersona(conversation.id, on, NOW);
    const second = await service.ensureConversationPersona(conversation.id, on, NOW);
    expect(second.imported).toBe(false);
    expect(second.personaId).toBe(first.personaId);
    expect(await client.persona.count()).toBe(before + 1);
    expect(
      await client.personaVersion.count({ where: { personaId: first.personaId! } })
    ).toBe(1);
  });

  it('survives a two-window race with exactly one persona and one version', async () => {
    const { client, service } = await openFresh();
    const conversation = await conversationWithLegacy(client, 'Concurrent prompt.');
    const results = await Promise.all([
      service.ensureConversationPersona(conversation.id, on, NOW),
      service.ensureConversationPersona(conversation.id, on, NOW),
    ]);
    const personaIds = new Set(results.map((result) => result.personaId));
    expect(personaIds.size).toBe(1);
    const personaId = results[0].personaId!;
    expect(await client.persona.count({ where: { importedFromConversationId: conversation.id } })).toBe(1);
    expect(await client.personaVersion.count({ where: { personaId } })).toBe(1);
    expect(await client.persona.count({ where: { name: 'Custom (imported)' } })).toBeGreaterThanOrEqual(1);
  });

  it('gives two legacy conversations their own imported personas', async () => {
    const { client, service } = await openFresh();
    const first = await conversationWithLegacy(client, 'First prompt.');
    const second = await conversationWithLegacy(client, 'Second prompt.');
    const one = await service.ensureConversationPersona(first.id, on, NOW);
    const two = await service.ensureConversationPersona(second.id, on, NOW);
    expect(one.personaId).not.toBe(two.personaId);
    expect(await client.persona.count({ where: { importedFromConversationId: { not: null } } })).toBe(2);
  });

  it('leaves a conversation without a prompt untouched', async () => {
    const { client, service } = await openFresh();
    const before = await client.persona.count();
    const conversation = await conversationWithLegacy(client, null);
    const result = await service.ensureConversationPersona(conversation.id, on, NOW);
    expect(result).toEqual({ personaId: null, imported: false, promptImportedAt: null });
    expect(await client.persona.count()).toBe(before);
    const row = await client.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(row.personaId).toBeNull();
    expect(row.promptImportedAt).toBeNull();
  });

  it('does nothing when the flag is off', async () => {
    const { client, service } = await openFresh();
    const before = await client.persona.count();
    const conversation = await conversationWithLegacy(client, 'Legacy text.');
    const result = await service.ensureConversationPersona(conversation.id, off, NOW);
    expect(result).toEqual({ personaId: null, imported: false, promptImportedAt: null });
    expect(await client.persona.count()).toBe(before);
    const row = await client.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(row.metadata).toEqual({ systemPrompt: 'Legacy text.' });
    expect(row.promptImportedAt).toBeNull();
  });
});
