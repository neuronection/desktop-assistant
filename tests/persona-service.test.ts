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
const config = (overrides: Record<string, unknown> = {}) => ({
  language: 'en',
  personas: { enabled: true, defaultPersonaId: null },
  ...overrides,
});

let dir: string | null = null;
afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

async function openFresh(): Promise<{ client: PrismaClient; service: PersonaService }> {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-service-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  return { client, service: new PersonaService(() => client) };
}

function hash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function schemaFor(prompt: string): Record<string, { required?: boolean }> {
  return Object.fromEntries(
    [...prompt.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*\}\}/g)].map(
      (match) => [match[1], {}]
    )
  );
}

async function createUserPersona(
  client: PrismaClient,
  options: {
    name?: string;
    status?: string;
    deletedAt?: Date | null;
    prompt?: string;
    responseLanguage?: string;
    languageNotes?: string;
    skills?: { skillKey: string; activation: string; priority?: number }[];
    rules?: { toolKey: string; mode: string }[];
  } = {}
): Promise<{ personaId: string; versionId: string }> {
  const suffix = Math.random().toString(36).slice(2);
  const name = options.name ?? `User persona ${suffix}`;
  const prompt = options.prompt ?? 'You are a careful assistant.';
  const persona = await client.persona.create({
    data: {
      key: `user-${suffix}`,
      seedKey: null,
      scope: 'user',
      ownerId: 'local',
      name,
      nameNormalized: normalizePersonaName(name),
      status: options.status ?? 'published',
      deletedAt: options.deletedAt ?? null,
      copyable: true,
      createdAt: NOW,
      updatedAt: NOW,
    },
  });
  const version = await client.personaVersion.create({
    data: {
      personaId: persona.id,
      version: 1,
      defaultLocale: 'en',
      promptTemplate: prompt,
      templateEngine: 'restricted',
      variablesSchema: schemaFor(prompt),
      responseLanguage: options.responseLanguage ?? 'auto',
      languageNotes: options.languageNotes ?? '',
      generationConfig: {},
      contentHash: hash(prompt),
      publishedAt: NOW,
      createdAt: NOW,
      ...(options.skills?.length
        ? {
            skillDefaults: {
              create: options.skills.map((skill) => ({
                skillKey: skill.skillKey,
                activation: skill.activation,
                priority: skill.priority ?? 0,
                variables: {},
              })),
            },
          }
        : {}),
      ...(options.rules?.length
        ? {
            toolRules: {
              create: options.rules.map((rule) => ({
                toolKey: rule.toolKey,
                mode: rule.mode,
              })),
            },
          }
        : {}),
    },
  });
  await client.persona.update({
    where: { id: persona.id },
    data: { currentVersionId: version.id },
  });
  return { personaId: persona.id, versionId: version.id };
}

async function addVersion(
  client: PrismaClient,
  personaId: string,
  version: number,
  prompt: string,
  publishedAt: Date | null = NOW
): Promise<string> {
  const row = await client.personaVersion.create({
    data: {
      personaId,
      version,
      defaultLocale: 'en',
      promptTemplate: prompt,
      templateEngine: 'restricted',
      variablesSchema: schemaFor(prompt),
      responseLanguage: 'auto',
      languageNotes: '',
      generationConfig: {},
      contentHash: hash(prompt),
      publishedAt,
      createdAt: NOW,
    },
  });
  await client.persona.update({ where: { id: personaId }, data: { currentVersionId: row.id } });
  return row.id;
}

const conversation = (overrides: Record<string, unknown> = {}) => ({
  id: 'conv-1',
  title: 'A chat',
  personaId: null,
  personaLocale: null,
  freeTextPrompt: null,
  ...overrides,
});

describe('plan 87d persona service resolution', () => {
  it('is a no-op when the flag is off', async () => {
    const { service } = await openFresh();
    const snapshot = await service.resolveForTurn({
      conversation: conversation(),
      config: config({ personas: { enabled: false, defaultPersonaId: null } }),
      now: NOW,
    });
    expect(snapshot).toBeNull();
  });

  it('resolves the built-in default for a clean conversation', async () => {
    const { service } = await openFresh();
    const snapshot = await service.resolveForTurn({
      conversation: conversation(),
      config: config(),
      now: NOW,
    });
    expect(snapshot).not.toBeNull();
    expect(snapshot?.personaName).toBe('General assistant');
    expect(snapshot?.scope).toBe('built-in');
    expect(snapshot?.version).toBe(1);
    expect(snapshot?.overlay).toContain('general desktop assistant');
    expect(snapshot?.fallback).toBeNull();
  });

  it('prefers the user default over the built-in default and pins win over both', async () => {
    const { client, service } = await openFresh();
    const user = await createUserPersona(client, {
      name: 'My analyst',
      prompt: 'You are my analyst. {{user.first_name}}',
    });
    await client.personaDefault.create({
      data: { scope: 'user', ownerId: 'local', personaId: user.personaId, locked: false, createdAt: NOW },
    });

    const defaulted = await service.resolveForTurn({
      conversation: conversation(),
      config: config(),
      now: NOW,
    });
    expect(defaulted?.personaId).toBe(user.personaId);
    expect(defaulted?.personaName).toBe('My analyst');
    expect(defaulted?.overlay).toMatch(/^You are my analyst\. /);

    const pinned = await service.resolveForTurn({
      conversation: conversation({ personaId: user.personaId }),
      config: config({ personas: { enabled: true, defaultPersonaId: null } }),
      now: NOW,
    });
    expect(pinned?.personaId).toBe(user.personaId);
  });

  it('honors config.defaultPersonaId as the user default', async () => {
    const { client, service } = await openFresh();
    const user = await createUserPersona(client, { name: 'Configured', prompt: 'Configured persona.' });
    const snapshot = await service.resolveForTurn({
      conversation: conversation(),
      config: config({ personas: { enabled: true, defaultPersonaId: user.personaId } }),
      now: NOW,
    });
    expect(snapshot?.personaName).toBe('Configured');
  });

  it('selects locale display text and falls back to the source locale silently', async () => {
    const { client, service } = await openFresh();
    const user = await createUserPersona(client, {
      name: 'English name',
      prompt: 'Prompt text.',
      languageNotes: 'English notes.',
    });
    const version = await client.personaVersion.findUniqueOrThrow({ where: { id: user.versionId } });
    await client.personaLocale.create({
      data: {
        versionId: version.id,
        locale: 'el',
        revision: 1,
        name: 'Ελληνικό όνομα',
        description: '',
        languageNotes: 'Ελληνικές σημειώσεις.',
        status: 'published',
        source: 'authored',
        contentHash: hash('el'),
      },
    });

    const greek = await service.resolveForTurn({
      conversation: conversation({ personaId: user.personaId, personaLocale: 'el' }),
      config: config(),
      now: NOW,
    });
    expect(greek?.locale).toBe('el');
    expect(greek?.personaName).toBe('Ελληνικό όνομα');
    expect(greek?.languageNotes).toBe('Ελληνικές σημειώσεις.');

    const french = await service.resolveForTurn({
      conversation: conversation({ personaId: user.personaId, personaLocale: 'fr' }),
      config: config(),
      now: NOW,
    });
    expect(french?.locale).toBe('en');
    expect(french?.personaName).toBe('English name');
    expect(french?.languageNotes).toBe('English notes.');
    expect(JSON.stringify(french)).not.toContain('persona.fr');
  });

  it('falls back to the same persona last published version when the current one is unrenderable', async () => {
    const { client, service } = await openFresh();
    const user = await createUserPersona(client, { name: 'Last good', prompt: 'Good version one.' });
    await addVersion(client, user.personaId, 2, 'Broken {{nope}} template.');
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const snapshot = await service.resolveForTurn({
        conversation: conversation({ personaId: user.personaId }),
        config: config(),
        now: NOW,
      });
      expect(snapshot?.personaId).toBe(user.personaId);
      expect(snapshot?.version).toBe(1);
      expect(snapshot?.overlay).toBe('Good version one.');
      expect(snapshot?.fallback).toEqual({
        from: expect.any(String),
        to: snapshot?.versionId,
        reason: 'render_failed',
      });
      const events = log.mock.calls.map((call) => String(call[1] ?? ''));
      expect(events.some((line) => line.includes('"type":"fallback"'))).toBe(true);
      expect(events.join('\n')).not.toContain('Broken {{nope}}');
    } finally {
      log.mockRestore();
    }
  });

  it('keeps an archived pinned persona but blocks a tombstoned one', async () => {
    const { client, service } = await openFresh();
    const archived = await createUserPersona(client, {
      name: 'Archived',
      prompt: 'Archived prompt.',
      status: 'archived',
    });
    const kept = await service.resolveForTurn({
      conversation: conversation({ personaId: archived.personaId }),
      config: config(),
      now: NOW,
    });
    expect(kept?.status).toBe('archived');
    expect(kept?.overlay).toBe('Archived prompt.');

    const deleted = await createUserPersona(client, {
      name: 'Deleted',
      prompt: 'Deleted prompt.',
      status: 'archived',
      deletedAt: NOW,
    });
    await expect(
      service.resolveForTurn({
        conversation: conversation({ personaId: deleted.personaId }),
        config: config(),
        now: NOW,
      })
    ).rejects.toBeInstanceOf(PersonaUnavailableError);
  });

  it('skips an archived user default and uses the built-in default', async () => {
    const { client, service } = await openFresh();
    const archived = await createUserPersona(client, {
      name: 'Old default',
      prompt: 'Old.',
      status: 'archived',
    });
    await client.personaDefault.create({
      data: { scope: 'user', ownerId: 'local', personaId: archived.personaId, locked: false, createdAt: NOW },
    });
    const snapshot = await service.resolveForTurn({
      conversation: conversation(),
      config: config(),
      now: NOW,
    });
    expect(snapshot?.personaName).toBe('General assistant');
  });

  it('maps tool rules and skill activations (always/off with unsupported reasons)', async () => {
    const { client, service } = await openFresh();
    const user = await createUserPersona(client, {
      name: 'Rules',
      prompt: 'Rules persona.',
      rules: [
        { toolKey: 'web_fetch', mode: 'allow' },
        { toolKey: 'echo', mode: 'inherit' },
      ],
      skills: [
        { skillKey: 'research', activation: 'always', priority: 2 },
        { skillKey: 'manual-only', activation: 'available', priority: 1 },
      ],
    });
    const snapshot = await service.resolveForTurn({
      conversation: conversation({ personaId: user.personaId }),
      config: config(),
      now: NOW,
    });
    expect(snapshot?.toolRules).toEqual([{ toolKey: 'web_fetch', mode: 'allow' }]);
    expect(snapshot?.alwaysSkillKeys).toEqual(['research']);
    expect(snapshot?.skillDefaults).toEqual(
      expect.arrayContaining([
        { skillKey: 'manual-only', activation: 'off', priority: 1, unsupportedReason: 'activation_unsupported' },
      ])
    );
  });

  it('freezes variables and exposes a stable cache key + content hash', async () => {
    const { service } = await openFresh();
    const first = await service.resolveForTurn({
      conversation: conversation({ title: 'Frozen title' }),
      config: config(),
      now: NOW,
      context: { userDisplayName: 'Alex Doe', workspaceName: 'work', deviceOs: 'Linux' },
    });
    const second = await service.resolveForTurn({
      conversation: conversation({ title: 'Frozen title' }),
      config: config(),
      now: NOW,
      context: { userDisplayName: 'Alex Doe', workspaceName: 'work', deviceOs: 'Linux' },
    });
    expect(first?.cacheKey).toBe(second?.cacheKey);
    expect(first?.cacheKey).toBe(`${first?.versionId}:en:${first?.contentHash}`);
    expect(first?.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first?.variableSnapshot).toMatchObject({
      conversation: { title: 'Frozen title' },
      user: { display_name: 'Alex Doe' },
      workspace: { name: 'work' },
      device: { os: 'Linux' },
    });
  });

  it('keeps the legacy prompt path when the flag is on but no persona is pinned (T2 no-op import)', async () => {
    const { client, service } = await openFresh();
    const before = await client.persona.count();
    const snapshot = await service.resolveForTurn({
      conversation: conversation({ freeTextPrompt: 'Legacy custom instructions.' }),
      config: config(),
      now: NOW,
    });
    expect(snapshot).toBeNull();
    expect(await client.persona.count()).toBe(before);
  });
});
