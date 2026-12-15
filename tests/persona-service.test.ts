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
import {
  MAX_AVATAR_DECODED_BYTES,
  MAX_PERSONA_MEDIA_DECODED_BYTES,
  MAX_TAG_IMAGE_DECODED_BYTES,
  normalizePersonaImageDataUrl,
} from '@main/services/personaMedia';
import { makeJpeg, makeNoisyPng, makePng, makeWebp, toDataUrl } from './helpers/image-fixtures';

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

  it('lets the PersonaDefault table row win over config.defaultPersonaId', async () => {
    const { client, service } = await openFresh();
    const tableDefault = await createUserPersona(client, {
      name: 'Table default',
      prompt: 'Table wins.',
    });
    const configured = await createUserPersona(client, {
      name: 'Config default',
      prompt: 'Config loses.',
    });
    await client.personaDefault.create({
      data: {
        scope: 'user',
        ownerId: 'local',
        personaId: tableDefault.personaId,
        locked: false,
        createdAt: NOW,
      },
    });
    const snapshot = await service.resolveForTurn({
      conversation: conversation(),
      config: config({ personas: { enabled: true, defaultPersonaId: configured.personaId } }),
      now: NOW,
    });
    expect(snapshot?.personaName).toBe('Table default');
    const rows = await service.list(configured.personaId);
    expect(rows.find((row) => row.isDefault)?.id).toBe(tableDefault.personaId);
  });

  it('makes a built-in persona the default through the owner default row', async () => {
    const { client, service } = await openFresh();
    const research = await client.persona.findUniqueOrThrow({
      where: { seedKey: 'desktop-research' },
    });
    await expect(service.setDefault(research.id)).resolves.toEqual({
      ok: true,
      defaultPersonaId: research.id,
    });
    const defaultRow = await client.personaDefault.findFirstOrThrow({
      where: { scope: 'user', ownerId: 'local' },
    });
    expect(defaultRow.personaId).toBe(research.id);
    const snapshot = await service.resolveForTurn({
      conversation: conversation(),
      config: config({ personas: { enabled: true, defaultPersonaId: null } }),
      now: NOW,
    });
    expect(snapshot?.personaId).toBe(research.id);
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
      context: { userDisplayName: 'Alex Doe', deviceOs: 'Linux' },
    });
    expect(first?.cacheKey).toBe(second?.cacheKey);
    expect(first?.cacheKey).toBe(`${first?.versionId}:en:${first?.contentHash}`);
    expect(first?.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first?.variableSnapshot).toMatchObject({
      conversation: { title: 'Frozen title' },
      user: { display_name: 'Alex Doe' },
      device: { os: 'Linux' },
      workspace: { name: 'work' },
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

describe('plan 87d localized metadata', () => {
  const localeHash = (locale: string, name: string, description: string, notes: string) =>
    createHash('sha256')
      .update(`${locale}:${name}:${description}:${notes}`, 'utf8')
      .digest('hex');

  it('creates locale variants, exposes them in detail and list rows, and hashes them', async () => {
    const { service } = await openFresh();
    const created = await service.create({
      name: 'Localized',
      description: 'Source description',
      promptTemplate: 'Reply briefly.',
      locales: [
        {
          locale: 'el',
          name: 'Ελληνικό',
          description: 'Ελληνική περιγραφή',
          languageNotes: 'Σημειώσεις',
        },
        { locale: 'de', name: '', description: '', languageNotes: '' },
      ],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.persona.locales).toHaveLength(1);
    const greek = created.persona.locales[0];
    expect(greek).toMatchObject({
      locale: 'el',
      revision: 1,
      name: 'Ελληνικό',
      description: 'Ελληνική περιγραφή',
      languageNotes: 'Σημειώσεις',
      status: 'published',
      source: 'authored',
      contentHash: localeHash('el', 'Ελληνικό', 'Ελληνική περιγραφή', 'Σημειώσεις'),
    });
    const rows = await service.list();
    expect(rows.find((row) => row.id === created.persona.id)?.locales).toEqual(
      created.persona.locales
    );
  });

  it('refuses an invalid, duplicate or localized-prompt row with typed errors', async () => {
    const { service } = await openFresh();
    await expect(
      service.create({
        name: 'Bad locale',
        promptTemplate: 'x',
        locales: [{ locale: 'ja', name: 'Japanese' }],
      })
    ).resolves.toEqual({ ok: false, error: 'invalid_locale', key: 'ja' });
    await expect(
      service.create({
        name: 'Duplicate locale',
        promptTemplate: 'x',
        locales: [
          { locale: 'el', name: 'One' },
          { locale: 'EL', name: 'Two' },
        ],
      })
    ).resolves.toEqual({ ok: false, error: 'duplicate_locale', key: 'el' });
    await expect(
      service.create({
        name: 'Localized prompt',
        promptTemplate: 'x',
        locales: [{ locale: 'el', name: 'One', promptTemplate: 'Κείμενο' }],
      })
    ).resolves.toEqual({ ok: false, error: 'prompt_unsupported' });
    await expect(
      service.create({
        name: 'Partial row',
        promptTemplate: 'x',
        locales: [{ locale: 'el', name: '', description: 'Only a description' }],
      })
    ).resolves.toEqual({
      ok: false,
      error: 'invalid_input',
      reason: 'locale_name',
      key: 'el',
    });
  });

  it('writes an immutable locale row per version and clears empty rows', async () => {
    const { client, service } = await openFresh();
    const created = await service.create({
      name: 'Versions',
      promptTemplate: 'v1',
      locales: [{ locale: 'el', name: 'Πρώτη έκδοση' }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const updated = await service.update(created.persona.id, {
      promptTemplate: 'v2',
      locales: [
        { locale: 'el', name: 'Δεύτερη έκδοση' },
        { locale: 'fr', name: 'Version française' },
        { locale: 'de', name: '   ', description: '', languageNotes: '' },
      ],
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) {
      return;
    }
    const current = updated.persona.versions.find(
      (version) => version.id === updated.persona.currentVersionId
    );
    expect(current?.version).toBe(2);
    const rows = updated.persona.locales;
    expect(rows.map((row) => row.locale)).toEqual(['el', 'fr']);
    const greek = rows.find((row) => row.locale === 'el');
    expect(greek).toMatchObject({
      revision: 1,
      name: 'Δεύτερη έκδοση',
      contentHash: localeHash('el', 'Δεύτερη έκδοση', '', ''),
    });
    expect(greek?.contentHash).not.toBe(
      created.persona.locales.find((row) => row.locale === 'el')?.contentHash
    );
    const older = await service.get(created.persona.id);
    expect(older.ok).toBe(true);
    if (older.ok) {
      const firstVersion = older.persona.versions.find((version) => version.version === 1);
      const firstLocale = await client.personaLocale.findFirst({
        where: { versionId: firstVersion?.id, locale: 'el' },
      });
      expect(firstLocale?.name).toBe('Πρώτη έκδοση');
    }

    const cleared = await service.update(created.persona.id, {
      promptTemplate: 'v3',
      locales: [],
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.persona.locales).toEqual([]);
    }
  });

  it('keeps the current locale rows when an update omits the field', async () => {
    const { service } = await openFresh();
    const created = await service.create({
      name: 'Preserve',
      promptTemplate: 'v1',
      locales: [{ locale: 'el', name: 'Ελληνικό' }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const updated = await service.update(created.persona.id, { description: 'Changed' });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.persona.locales).toHaveLength(1);
      expect(updated.persona.locales[0]).toMatchObject({
        locale: 'el',
        revision: 1,
        name: 'Ελληνικό',
      });
    }
  });

  it('persists machine provenance with a server-computed source hash and clears review on source change', async () => {
    const { service } = await openFresh();
    const created = await service.create({
      name: 'Machine source',
      description: 'Source description',
      languageNotes: 'Source notes',
      promptTemplate: 'Prompt.',
      locales: [
        { locale: 'el', name: 'Μετάφραση', source: 'machine' },
        { locale: 'de', name: 'Deutsch' },
      ],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const sourceHash = localeHash('en', 'Machine source', 'Source description', 'Source notes');
    const greek = created.persona.locales.find((row) => row.locale === 'el');
    expect(greek).toMatchObject({
      source: 'machine',
      sourceHash,
      reviewedBy: null,
      reviewedAt: null,
      needsReview: true,
      contentHash: localeHash('el', 'Μετάφραση', '', ''),
    });
    const german = created.persona.locales.find((row) => row.locale === 'de');
    expect(german).toMatchObject({
      source: 'authored',
      sourceHash: german?.contentHash,
      needsReview: false,
    });

    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const reviewed = await service.reviewLocale(created.persona.id, {
        locale: 'el',
        contentHash: greek!.contentHash,
      });
      expect(reviewed.ok).toBe(true);
      if (reviewed.ok) {
        const row = reviewed.persona.locales.find((entry) => entry.locale === 'el');
        expect(row).toMatchObject({
          reviewedBy: 'local',
          needsReview: false,
        });
        expect(row?.reviewedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      }
      const events = log.mock.calls.map((call) => String(call[1] ?? ''));
      expect(events.some((line) => line.includes('"type":"review"') && line.includes('"locale":"el"'))).toBe(true);
      expect(events.join('\n')).not.toContain('Μετάφραση');
    } finally {
      log.mockRestore();
    }

    await expect(
      service.reviewLocale(created.persona.id, { locale: 'el', contentHash: '0'.repeat(64) })
    ).resolves.toEqual({
      ok: false,
      error: 'invalid_input',
      reason: 'locale_changed',
      key: 'el',
    });
    await expect(
      service.reviewLocale(created.persona.id, { locale: 'fr', contentHash: '0'.repeat(64) })
    ).resolves.toEqual({
      ok: false,
      error: 'invalid_input',
      reason: 'locale_not_found',
      key: 'fr',
    });

    // An unrelated update (same source) keeps the reviewed machine row.
    const renamed = await service.update(created.persona.id, { description: 'Source description' });
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      const row = renamed.persona.locales.find((entry) => entry.locale === 'el');
      expect(row).toMatchObject({ reviewedBy: 'local', needsReview: false });
    }

    // Changing the source description clears the review and flags review stale.
    const changed = await service.update(created.persona.id, { description: 'Changed source' });
    expect(changed.ok).toBe(true);
    if (changed.ok) {
      const row = changed.persona.locales.find((entry) => entry.locale === 'el');
      expect(row).toMatchObject({
        source: 'machine',
        reviewedBy: null,
        reviewedAt: null,
        needsReview: true,
        sourceHash,
      });
      const rereviewed = await service.reviewLocale(created.persona.id, {
        locale: 'el',
        contentHash: row!.contentHash,
      });
      expect(rereviewed.ok).toBe(true);
      if (rereviewed.ok) {
        expect(rereviewed.persona.locales.find((entry) => entry.locale === 'el')).toMatchObject({
          reviewedBy: 'local',
          needsReview: false,
          sourceHash: localeHash('en', 'Machine source', 'Changed source', 'Source notes'),
        });
      }
    }

    // Replacing locales clears any review state on new rows.
    const rewritten = await service.update(created.persona.id, {
      locales: [{ locale: 'el', name: 'Νέα μετάφραση', source: 'machine' }],
    });
    expect(rewritten.ok).toBe(true);
    if (rewritten.ok) {
      expect(rewritten.persona.locales[0]).toMatchObject({
        source: 'machine',
        reviewedBy: null,
        needsReview: true,
      });
    }
  });

  it('reconciles editor-shaped locale payloads, preserving machine provenance and review only when content and source are unchanged', async () => {
    const { service } = await openFresh();
    const created = await service.create({
      name: 'Machine source',
      description: 'Source description',
      promptTemplate: 'Prompt.',
      locales: [{ locale: 'el', name: 'Μετάφραση', source: 'machine' }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const greek = created.persona.locales.find((row) => row.locale === 'el')!;
    const reviewed = await service.reviewLocale(created.persona.id, {
      locale: 'el',
      contentHash: greek.contentHash,
    });
    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) {
      return;
    }
    const original = reviewed.persona.locales.find((row) => row.locale === 'el')!;
    expect(original).toMatchObject({
      source: 'machine',
      reviewedBy: 'local',
      needsReview: false,
    });

    // Editor `toInput` always sends the locales array; an unrelated save must
    // keep the machine row and its audited review.
    const editorPayload = (overrides: Record<string, unknown> = {}) => ({
      name: 'Machine source',
      description: 'Source description',
      icon: 'sparkles' as const,
      accent: 'neutral' as const,
      promptTemplate: 'Prompt.',
      responseLanguage: 'auto',
      languageNotes: '',
      defaultLocale: 'en',
      locales: [
        {
          locale: 'el',
          name: 'Μετάφραση',
          description: '',
          languageNotes: '',
          source: 'machine' as const,
        },
      ],
      toolRules: [],
      skillDefaults: [],
      ...overrides,
    });
    const unrelated = await service.update(created.persona.id, editorPayload({ promptTemplate: 'Prompt v2.' }));
    expect(unrelated.ok).toBe(true);
    if (unrelated.ok) {
      const row = unrelated.persona.locales.find((entry) => entry.locale === 'el');
      expect(row).toMatchObject({
        source: 'machine',
        sourceHash: original.sourceHash,
        reviewedBy: 'local',
        reviewedAt: original.reviewedAt,
        needsReview: false,
      });
    }

    // Changing the translated content clears the review but keeps machine source.
    const changedContent = await service.update(
      created.persona.id,
      editorPayload({
        locales: [
          {
            locale: 'el',
            name: 'Νέα μετάφραση',
            description: '',
            languageNotes: '',
            source: 'machine',
          },
        ],
      })
    );
    expect(changedContent.ok).toBe(true);
    if (changedContent.ok) {
      const row = changedContent.persona.locales.find((entry) => entry.locale === 'el');
      expect(row).toMatchObject({
        source: 'machine',
        reviewedBy: null,
        reviewedAt: null,
        needsReview: true,
      });
    }

    // Re-review, then change the source description while forwarding the same
    // machine row: review clears again and needs-review is flagged.
    const reviewedAgain = await service.reviewLocale(created.persona.id, {
      locale: 'el',
      contentHash: changedContent.ok ? changedContent.persona.locales[0].contentHash : '',
    });
    expect(reviewedAgain.ok).toBe(true);
    const changedSource = await service.update(
      created.persona.id,
      editorPayload({
        description: 'Changed source description',
        locales: [
          {
            locale: 'el',
            name: 'Νέα μετάφραση',
            description: '',
            languageNotes: '',
            source: 'machine',
          },
        ],
      })
    );
    expect(changedSource.ok).toBe(true);
    if (changedSource.ok) {
      expect(changedSource.persona.locales[0]).toMatchObject({
        source: 'machine',
        reviewedBy: null,
        reviewedAt: null,
        needsReview: true,
      });
    }

    // Omitting the source declaration switches the row to authored and clears review.
    const changedToAuthored = await service.update(
      created.persona.id,
      editorPayload({
        description: 'Changed source description',
        locales: [{ locale: 'el', name: 'Νέα μετάφραση', description: '', languageNotes: '' }],
      })
    );
    expect(changedToAuthored.ok).toBe(true);
    if (changedToAuthored.ok) {
      const row = changedToAuthored.persona.locales[0];
      expect(row).toMatchObject({
        source: 'authored',
        reviewedBy: null,
        reviewedAt: null,
        needsReview: false,
      });
      expect(row.sourceHash).toBe(row.contentHash);
    }

    for (const forged of [
      { reviewedBy: 'local' },
      { reviewedAt: '2026-12-15T00:00:00.000Z' },
      { sourceHash: 'a'.repeat(64) },
      { source: 'authored' },
    ]) {
      await expect(
        service.update(created.persona.id, {
          locales: [{ locale: 'el', name: 'Forged', ...forged } as never],
        })
      ).resolves.toMatchObject({ ok: false, error: 'invalid_input' });
    }
    await expect(
      service.update(created.persona.id, {
        locales: [{ locale: 'el', name: 'Forged', reviewedBy: 'local' } as never],
      })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'locale_review' });
  });

  it('accepts and persists defaultLocale source-language editing on create and update', async () => {
    const { service } = await openFresh();
    const created = await service.create({
      name: 'Quelle',
      description: 'Beschreibung',
      promptTemplate: 'Antworte kurz.',
      defaultLocale: 'DE',
      locales: [{ locale: 'en', name: 'Source' }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.persona.defaultLocale).toBe('de');
    expect(created.persona.versions[0]?.defaultLocale).toBe('de');
    expect(created.persona.locales[0]?.locale).toBe('en');

    const updated = await service.update(created.persona.id, {
      defaultLocale: 'fr',
      locales: [{ locale: 'en', name: 'Source' }],
    });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.persona.defaultLocale).toBe('fr');
      expect(updated.persona.version).toBe(2);
      expect(updated.persona.versions.find((v) => v.version === 2)?.defaultLocale).toBe('fr');
    }

    const omitted = await service.update(created.persona.id, { description: 'Neu' });
    expect(omitted.ok).toBe(true);
    if (omitted.ok) {
      expect(omitted.persona.defaultLocale).toBe('fr');
    }

    await expect(
      service.create({
        name: 'Wrong',
        promptTemplate: 'x',
        defaultLocale: 'xx',
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_locale', key: 'xx' });
    await expect(
      service.update(created.persona.id, { defaultLocale: 'ja' })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_locale', key: 'ja' });
  });

  it('refuses authored provenance declarations and reviews on read-only rows', async () => {
    const { service } = await openFresh();
    await expect(
      service.create({
        name: 'Forged',
        promptTemplate: 'x',
        locales: [{ locale: 'el', name: 'Ελληνικά', source: 'authored' as never }],
      })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'locale_source' });
    const builtIn = (await service.list()).find((row) => row.scope === 'built-in');
    expect(builtIn).toBeDefined();
    await expect(
      service.reviewLocale(builtIn!.id, { locale: 'en', contentHash: 'a'.repeat(64) })
    ).resolves.toEqual({ ok: false, error: 'read_only' });
  });
});

describe('persona icon and accent vocabulary', () => {
  it('rejects invalid icon/accent on create and update, and normalizes legacy values on unrelated update', async () => {
    const { client, service } = await openFresh();
    await expect(
      service.create({ name: 'Bad icon', promptTemplate: 'x', icon: 'target' })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'icon' });
    await expect(
      service.create({ name: 'Bad accent', promptTemplate: 'x', accent: 'amber' })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'accent' });

    const created = await service.create({
      name: 'Valid tokens',
      promptTemplate: 'x',
      icon: 'compass',
      accent: 'warning',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.persona).toMatchObject({ icon: 'compass', accent: 'warning' });
    await expect(
      service.update(created.persona.id, { icon: 'target' })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'icon' });
    await expect(
      service.update(created.persona.id, { accent: 'amber' })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'accent' });

    const legacy = await createUserPersona(client, { name: 'Legacy tokens' });
    await client.persona.update({
      where: { id: legacy.personaId },
      data: { icon: 'target', accent: 'amber' },
    });
    const normalized = await service.update(legacy.personaId, { description: 'Unrelated save' });
    expect(normalized.ok).toBe(true);
    if (normalized.ok) {
      expect(normalized.persona).toMatchObject({ icon: 'sparkles', accent: 'neutral' });
    }
  });
});

describe('persona media and tags', () => {
  const pngUrl = (): string => toDataUrl('png', makePng());
  const jpegUrl = (): string => toDataUrl('jpeg', makeJpeg());
  const webpUrl = (): string => toDataUrl('webp', makeWebp());

  function bestValidPng(
    maxBytes: number,
    sizes: Array<[number, number]>
  ): { dataUrl: string; bytes: number } {
    let best: { dataUrl: string; bytes: number } | null = null;
    for (const [width, height] of sizes) {
      const result = normalizePersonaImageDataUrl(
        toDataUrl('png', makeNoisyPng(width, height, width + height)),
        maxBytes,
        'avatar'
      );
      if (result.ok && (!best || result.image.bytes > best.bytes)) {
        best = { dataUrl: result.image.dataUrl, bytes: result.image.bytes };
      }
    }
    if (!best) {
      throw new Error(`no valid image under ${maxBytes}`);
    }
    return best;
  }

  it('round-trips avatar and tags through create, update, clear, replace and duplicate', async () => {
    const { service } = await openFresh();
    const avatar = { dataUrl: pngUrl() };
    const logo = jpegUrl();
    const created = await service.create({
      name: 'Media persona',
      promptTemplate: 'Be visual.',
      avatar,
      tags: [
        { label: '  Work  ', icon: '  💼  ', imageUrl: logo },
        { label: 'Personal', icon: '   ', imageUrl: '' },
      ],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const normalizedAvatar = created.persona.avatar;
    const normalizedLogo = created.persona.tags[0].imageUrl;
    expect(normalizedAvatar?.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(normalizedLogo).toMatch(/^data:image\/jpeg;base64,/);
    expect(created.persona.tags).toEqual([
      { label: 'Work', icon: '💼', imageUrl: normalizedLogo },
      { label: 'Personal' },
    ]);
    const listRow = (await service.list()).find((row) => row.id === created.persona.id);
    expect(listRow).toMatchObject({ avatar: normalizedAvatar, tags: created.persona.tags });

    const duplicated = await service.duplicate(created.persona.id);
    expect(duplicated.ok).toBe(true);
    if (!duplicated.ok) {
      return;
    }
    expect(duplicated.persona.avatar).toEqual(normalizedAvatar);
    expect(duplicated.persona.tags).toEqual(created.persona.tags);

    // Omitted avatar and tags keep their current value.
    const renamed = await service.update(created.persona.id, { description: 'New description' });
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.persona.avatar).toEqual(normalizedAvatar);
      expect(renamed.persona.tags).toEqual(created.persona.tags);
    }

    // tags replaces the whole list; omitted avatar survives.
    const retagged = await service.update(created.persona.id, {
      tags: [{ label: 'Research' }],
    });
    expect(retagged.ok).toBe(true);
    if (retagged.ok) {
      expect(retagged.persona.avatar).toEqual(normalizedAvatar);
      expect(retagged.persona.tags).toEqual([{ label: 'Research' }]);
    }

    // avatar: null clears it; tags omitted still survive.
    const clearedAvatar = await service.update(created.persona.id, { avatar: null });
    expect(clearedAvatar.ok).toBe(true);
    if (clearedAvatar.ok) {
      expect(clearedAvatar.persona.avatar).toBeNull();
      expect(clearedAvatar.persona.tags).toEqual([{ label: 'Research' }]);
    }

    // New avatar + [] clears tags.
    const replaced = await service.update(created.persona.id, {
      avatar: { dataUrl: webpUrl() },
      tags: [],
    });
    expect(replaced.ok).toBe(true);
    if (replaced.ok) {
      expect(replaced.persona.avatar?.dataUrl).toMatch(/^data:image\/webp;base64,/);
      expect(replaced.persona.tags).toEqual([]);
    }
  });

  it('rejects invalid avatars (MIME, base64, size, magic)', async () => {
    const { service } = await openFresh();
    const base = { name: 'Bad avatar', promptTemplate: 'x' };
    await expect(
      service.create({ ...base, avatar: { dataUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_invalid' });
    await expect(
      service.create({ ...base, avatar: { dataUrl: 'data:image/png;base64,not base64!!' } })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_invalid' });
    const oversized = toDataUrl('png', makeNoisyPng(190, 180));
    expect(oversized.length).toBeGreaterThan(MAX_AVATAR_DECODED_BYTES);
    await expect(
      service.create({ ...base, avatar: { dataUrl: oversized } })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_too_large' });
    await expect(
      service.create({ ...base, avatar: { dataUrl: toDataUrl('png', makeJpeg()) } })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_magic' });
    await expect(
      service.create({ ...base, avatar: { dataUrl: toDataUrl('jpeg', makePng()) } })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_magic' });
    await expect(
      service.create({ ...base, avatar: { dataUrl: toDataUrl('webp', makePng()) } })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_magic' });
    await expect(
      service.create({ ...base, avatar: { dataUrl: 'https://example.com/avatar.png' } })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_remote_url' });
  });

  it('rejects invalid tags (count, label, duplicate casefold, icon, logo image)', async () => {
    const { service } = await openFresh();
    const base = { name: 'Bad tags', promptTemplate: 'x' };
    await expect(
      service.create({
        ...base,
        tags: Array.from({ length: 9 }, (_, index) => ({ label: `Tag ${index}` })),
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'tags' });
    await expect(service.create({ ...base, tags: [{ label: '   ' }] })).resolves.toMatchObject({
      ok: false,
      error: 'invalid_input',
      reason: 'tag_label',
    });
    await expect(
      service.create({ ...base, tags: [{ label: 'x'.repeat(33) }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'tag_label' });
    await expect(
      service.create({ ...base, tags: [{ label: 'Work' }, { label: ' work ' }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'duplicate_tag' });
    await expect(
      service.create({ ...base, tags: [{ label: 'Café' }, { label: 'CAFÉ' }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'duplicate_tag' });
    await expect(
      service.create({ ...base, tags: [{ label: 'Straße' }, { label: 'STRASSE' }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'duplicate_tag' });
    await expect(
      service.create({ ...base, tags: [{ label: 'Tag', icon: 'x'.repeat(17) }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'tag_icon' });
    await expect(
      service.create({ ...base, tags: [{ label: 'Tag', imageUrl: 'data:image/gif;base64,R0lGODlh' }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'tag_image_invalid' });
    const oversizedTag = toDataUrl('png', makeNoisyPng(105, 105));
    expect(oversizedTag.length).toBeGreaterThan(MAX_TAG_IMAGE_DECODED_BYTES);
    await expect(
      service.create({ ...base, tags: [{ label: 'Tag', imageUrl: oversizedTag }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'tag_image_too_large' });
    await expect(
      service.create({ ...base, tags: [{ label: 'Tag', imageUrl: toDataUrl('png', makeJpeg()) }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'tag_image_magic' });
    await expect(
      service.create({ ...base, tags: [{ label: 'Tag', imageUrl: 'https://example.com/logo.png' }] })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'tag_image_remote_url' });
  });

  it('enforces the aggregate avatar+tags decoded cap per persona', async () => {
    const { service } = await openFresh();
    // Find valid images near each individual cap.
    const avatar = bestValidPng(
      MAX_AVATAR_DECODED_BYTES,
      Array.from({ length: 9 }, (_, i) => [176 + i, 180] as [number, number])
    );
    const tag = bestValidPng(
      MAX_TAG_IMAGE_DECODED_BYTES,
      Array.from({ length: 12 }, (_, i) =>
        Array.from({ length: 7 }, (_, j) => [105 + i, 94 + j] as [number, number])
      ).flat()
    );
    expect(avatar.bytes + 8 * tag.bytes).toBeGreaterThan(MAX_PERSONA_MEDIA_DECODED_BYTES);
    await expect(
      service.create({
        name: 'Aggregate bomb',
        promptTemplate: 'x',
        avatar: { dataUrl: avatar.dataUrl },
        tags: Array.from({ length: 8 }, (_, index) => ({
          label: `Tag ${index}`,
          imageUrl: tag.dataUrl,
        })),
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'media_too_large' });
  });

  it('defaults legacy rows to avatar null and tags []', async () => {
    const { client, service } = await openFresh();
    const listed = await service.list();
    expect(listed.length).toBeGreaterThan(0);
    for (const row of listed) {
      expect(row.avatar).toBeNull();
      expect(row.tags).toEqual([]);
    }
    const builtIn = listed.find((row) => row.scope === 'built-in');
    expect(builtIn).toBeDefined();
    const detail = await service.get(builtIn!.id);
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.persona.avatar).toBeNull();
      expect(detail.persona.tags).toEqual([]);
    }

    const legacy = await createUserPersona(client, { name: 'Legacy media row' });
    const legacyDetail = await service.get(legacy.personaId);
    expect(legacyDetail.ok).toBe(true);
    if (legacyDetail.ok) {
      expect(legacyDetail.persona.avatar).toBeNull();
      expect(legacyDetail.persona.tags).toEqual([]);
    }
  });
});
