import { describe, it, expect, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase } from '@main/db';
import { seedBuiltIns, normalizePersonaName } from '@main/ai/personas/seed';
import { PersonaService } from '@main/services/PersonaService';
import { PersonaUnavailableError } from '@main/ai/personas/types';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => process.cwd() },
}));

const SCHEMA_SQL = await readFile(path.resolve(__dirname, '../src/main/resources/schema.sql'), 'utf8');
const NOW = new Date('2026-12-11T10:00:00.000Z');
const enabled = { language: 'en', personas: { enabled: true, defaultPersonaId: null } };

let dir: string | null = null;
afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

async function openFresh(): Promise<{ client: PrismaClient; service: PersonaService }> {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-lifecycle-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  return { client, service: new PersonaService(() => client) };
}

function hash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

async function persona(
  client: PrismaClient,
  options: { name: string; status?: string; deletedAt?: Date | null; prompt?: string }
): Promise<{ personaId: string; versionId: string }> {
  const prompt = options.prompt ?? `Prompt for ${options.name}.`;
  const suffix = Math.random().toString(36).slice(2);
  const row = await client.persona.create({
    data: {
      key: `user-${suffix}`,
      seedKey: null,
      scope: 'user',
      ownerId: 'local',
      name: options.name,
      nameNormalized: normalizePersonaName(options.name),
      status: options.status ?? 'published',
      deletedAt: options.deletedAt ?? null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  });
  const version = await client.personaVersion.create({
    data: {
      personaId: row.id,
      version: 1,
      defaultLocale: 'en',
      promptTemplate: prompt,
      templateEngine: 'restricted',
      variablesSchema: {},
      responseLanguage: 'auto',
      languageNotes: '',
      generationConfig: {},
      contentHash: hash(prompt),
      publishedAt: NOW,
      createdAt: NOW,
    },
  });
  await client.persona.update({ where: { id: row.id }, data: { currentVersionId: version.id } });
  return { personaId: row.id, versionId: version.id };
}

const conversation = (overrides: Record<string, unknown> = {}) => ({
  id: 'conv-1',
  title: 'Chat',
  personaId: null,
  personaLocale: null,
  freeTextPrompt: null,
  ...overrides,
});

describe('plan 87d persona lifecycle', () => {
  it('hides an archived user persona from the new-chat default chain', async () => {
    const { client, service } = await openFresh();
    const archived = await persona(client, { name: 'Archived default', status: 'archived' });
    await client.personaDefault.create({
      data: { scope: 'user', ownerId: 'local', personaId: archived.personaId, locked: false, createdAt: NOW },
    });
    const snapshot = await service.resolveForTurn({ conversation: conversation(), config: enabled, now: NOW });
    expect(snapshot?.personaName).toBe('General assistant');
    expect(snapshot?.personaId).not.toBe(archived.personaId);
  });

  it('keeps an existing archived pin running with its last published overlay', async () => {
    const { client, service } = await openFresh();
    const archived = await persona(client, {
      name: 'Archived pinned',
      status: 'archived',
      prompt: 'Archived but still valid.',
    });
    const snapshot = await service.resolveForTurn({
      conversation: conversation({ personaId: archived.personaId }),
      config: enabled,
      now: NOW,
    });
    expect(snapshot?.status).toBe('archived');
    expect(snapshot?.overlay).toBe('Archived but still valid.');
  });

  it('blocks a deleted pin with a typed unavailable error and never silently switches persona', async () => {
    const { client, service } = await openFresh();
    const deleted = await persona(client, {
      name: 'Deleted persona',
      status: 'archived',
      deletedAt: NOW,
    });
    const error = await service
      .resolveForTurn({
        conversation: conversation({ personaId: deleted.personaId }),
        config: enabled,
        now: NOW,
      })
      .catch((reason: unknown) => reason as Error);
    expect(error).toBeInstanceOf(PersonaUnavailableError);
    expect(error.message).toContain('Choose another persona');
  });

  it('does not resolve an archived built-in default either', async () => {
    const { client, service } = await openFresh();
    const general = await client.persona.findUniqueOrThrow({ where: { seedKey: 'desktop-general' } });
    await client.persona.update({
      where: { id: general.id },
      data: { status: 'archived' },
    });
    const snapshot = await service.resolveForTurn({ conversation: conversation(), config: enabled, now: NOW });
    expect(snapshot).toBeNull();
  });

  it('reports a frozen cache key per version+locale+hash and changes it on a new version', async () => {
    const { client, service } = await openFresh();
    const user = await persona(client, { name: 'Cache test', prompt: 'Version one.' });
    const first = await service.resolveForTurn({
      conversation: conversation({ personaId: user.personaId }),
      config: enabled,
      now: NOW,
    });
    expect(first?.cacheKey).toBe(`${user.versionId}:en:${hash('Version one.')}`);

    const secondVersion = await client.personaVersion.create({
      data: {
        personaId: user.personaId,
        version: 2,
        defaultLocale: 'en',
        promptTemplate: 'Version two.',
        templateEngine: 'restricted',
        variablesSchema: {},
        responseLanguage: 'auto',
        languageNotes: '',
        generationConfig: {},
        contentHash: hash('Version two.'),
        publishedAt: NOW,
        createdAt: NOW,
      },
    });
    await client.persona.update({
      where: { id: user.personaId },
      data: { currentVersionId: secondVersion.id },
    });
    const second = await service.resolveForTurn({
      conversation: conversation({ personaId: user.personaId }),
      config: enabled,
      now: NOW,
    });
    expect(second?.cacheKey).not.toBe(first?.cacheKey);
    expect(second?.version).toBe(2);
  });
});
