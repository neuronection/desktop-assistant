import { describe, it, expect, afterEach, vi } from 'vitest';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase, readUserVersion, SCHEMA_VERSION } from '@main/db';
import { downMigration008 } from '@main/db/migrations/008-personas';
import { downMigration011 } from '@main/db/migrations/011-persona-media-assets';
import {
  BUILTIN_DEFAULT_SEED_KEY,
  BUILTIN_PERSONAS,
  normalizePersonaName,
  seedBuiltIns,
} from '@main/ai/personas/seed';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => process.cwd() },
}));

const SCHEMA_SQL = await readFile(path.resolve(__dirname, '../src/main/resources/schema.sql'), 'utf8');
const PERSONA_CONTRACT = JSON.parse(
  await readFile(path.resolve(__dirname, '../contracts/personas/persona.schema.json'), 'utf8')
) as {
  $defs: {
    persona: {
      properties: {
        icon: { enum: string[] };
        accent: { enum: string[] };
      };
    };
  };
};
const CONTRACT_ICONS = PERSONA_CONTRACT.$defs.persona.properties.icon.enum;
const CONTRACT_ACCENTS = PERSONA_CONTRACT.$defs.persona.properties.accent.enum;

const PERSONA_TABLES = [
  'Persona',
  'PersonaVersion',
  'PersonaLocale',
  'PersonaToolRule',
  'PersonaSkillDefault',
  'PersonaDefault',
] as const;

const PARTIAL_INDEXES = [
  'Persona_scoped_builtin_key_key',
  'Persona_scoped_user_key_key',
  'Persona_scoped_builtin_name_key',
  'Persona_scoped_user_name_key',
  'PersonaDefault_builtin_scope_key',
  'PersonaDefault_user_owner_key',
] as const;

const now = (): Date => new Date('2026-12-11T10:00:00.000Z');

async function tableNames(client: PrismaClient): Promise<string[]> {
  const rows = await client.$queryRawUnsafe<Array<{ name: string }>>(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;`
  );
  return rows.map((row) => row.name);
}

async function columnNames(client: PrismaClient, table: string): Promise<string[]> {
  const rows = await client.$queryRawUnsafe<Array<{ name: string }>>(`PRAGMA table_info("${table}");`);
  return rows.map((row) => row.name);
}

async function indexSql(client: PrismaClient, name: string): Promise<string | null> {
  const rows = await client.$queryRawUnsafe<Array<{ sql: string | null }>>(
    `SELECT sql FROM sqlite_master WHERE type='index' AND name = ?;`,
    name
  );
  return rows[0]?.sql ?? null;
}

let dir: string | null = null;

afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

async function openFresh(): Promise<{ client: PrismaClient; dbPath: string }> {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-migration-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  return { client, dbPath };
}

async function createPersona(
  client: PrismaClient,
  overrides: Partial<{
    key: string;
    seedKey: string | null;
    scope: string;
    ownerId: string | null;
    name: string;
    status: string;
    deletedAt: Date | null;
  }> = {}
): Promise<{ id: string; key: string; name: string }> {
  const name = overrides.name ?? `Persona ${Math.random().toString(36).slice(2)}`;
  const row = await client.persona.create({
    data: {
      key: overrides.key ?? `user-${Math.random().toString(36).slice(2)}`,
      seedKey: overrides.seedKey ?? null,
      scope: overrides.scope ?? 'user',
      // `null` is meaningful for built-in rows, so do not coalesce it away.
      ownerId: 'ownerId' in overrides ? (overrides.ownerId ?? null) : 'local',
      name,
      nameNormalized: normalizePersonaName(name),
      status: overrides.status ?? 'published',
      deletedAt: overrides.deletedAt ?? null,
      createdAt: now(),
      updatedAt: now(),
    },
  });
  return { id: row.id, key: row.key, name: row.name };
}

describe('plan 87d persona migration (v7 -> v8)', () => {
  it('creates the six persona tables, pin/attribution columns and partial uniques', async () => {
    const { client } = await openFresh();
    try {
      expect(await readUserVersion(client)).toBe(SCHEMA_VERSION);
      expect(SCHEMA_VERSION).toBe(11);
      expect(await tableNames(client)).toEqual(
        expect.arrayContaining([...PERSONA_TABLES, 'PersonaMediaAsset'])
      );
      expect(await columnNames(client, 'Persona')).toEqual(
        expect.arrayContaining(['avatar', 'tags'])
      );

      expect(await columnNames(client, 'Conversation')).toEqual(
        expect.arrayContaining(['personaId', 'personaLocale', 'promptImportedAt'])
      );
      expect(await columnNames(client, 'AiCall')).toEqual(
        expect.arrayContaining([
          'personaId',
          'personaVersionId',
          'personaLocale',
          'promptHash',
          'skillVersionIds',
          'boundToolKeys',
          'toolPolicyHash',
          'fallbackFrom',
          'fallbackTo',
        ])
      );

      for (const name of PARTIAL_INDEXES) {
        const sql = await indexSql(client, name);
        expect(sql, name).toContain('WHERE');
      }
    } finally {
      await client.$disconnect();
    }
  });

  it('normalizes out-of-vocabulary built-in and user icons/accent in migration 010', async () => {
    const { client, dbPath } = await openFresh();
    await seedBuiltIns(client);
    const research = await client.persona.findUniqueOrThrow({
      where: { seedKey: 'desktop-research' },
    });
    const focus = await client.persona.findUniqueOrThrow({ where: { seedKey: 'desktop-focus' } });
    await client.persona.update({
      where: { id: research.id },
      data: { icon: 'compass', accent: 'teal' },
    });
    await client.persona.update({
      where: { id: focus.id },
      data: { icon: 'target', accent: 'amber' },
    });
    const user = await createPersona(client, { name: 'Legacy user icon' });
    await client.persona.update({
      where: { id: user.id },
      data: { icon: 'target', accent: 'amber' },
    });
    await client.$executeRawUnsafe('PRAGMA user_version = 9;');
    await client.$disconnect();

    const reopened = await openDatabase(dbPath);
    try {
      expect(await bootDatabase(reopened, SCHEMA_SQL, dbPath)).toBe('upgraded');
      expect(await readUserVersion(reopened)).toBe(SCHEMA_VERSION);
      const researchAfter = await reopened.persona.findUniqueOrThrow({ where: { id: research.id } });
      expect(researchAfter).toMatchObject({ icon: 'search', accent: 'ai' });
      const focusAfter = await reopened.persona.findUniqueOrThrow({ where: { id: focus.id } });
      expect(focusAfter).toMatchObject({ icon: 'focus', accent: 'success' });
      const userAfter = await reopened.persona.findUniqueOrThrow({ where: { id: user.id } });
      expect(userAfter).toMatchObject({ icon: 'sparkles', accent: 'neutral' });
    } finally {
      await reopened.$disconnect();
    }
  });

  it('migration 010 is data-only and idempotent, with a pre-lift backup that restores the v9 profile', async () => {
    const { client, dbPath } = await openFresh();
    await seedBuiltIns(client);
    const research = await client.persona.findUniqueOrThrow({ where: { seedKey: 'desktop-research' } });
    await client.persona.update({
      where: { id: research.id },
      data: { icon: 'compass', accent: 'teal' },
    });
    const user = await createPersona(client, { name: 'Legacy user icon rows' });
    await client.persona.update({
      where: { id: user.id },
      data: { icon: 'target', accent: 'amber' },
    });
    await client.$executeRawUnsafe('PRAGMA user_version = 9;');
    await client.$disconnect();

    const reopened = await openDatabase(dbPath);
    try {
      expect(await bootDatabase(reopened, SCHEMA_SQL, dbPath)).toBe('upgraded');
      expect(await readUserVersion(reopened)).toBe(SCHEMA_VERSION);
      const upgraded = await reopened.persona.findUniqueOrThrow({ where: { id: research.id } });
      expect(upgraded).toMatchObject({ icon: 'search', accent: 'ai' });
      const userAfter = await reopened.persona.findUniqueOrThrow({ where: { id: user.id } });
      expect(userAfter).toMatchObject({ icon: 'sparkles', accent: 'neutral' });
    } finally {
      await reopened.$disconnect();
    }

    const backupPath = `${dbPath}.v9.bak`;
    expect(existsSync(backupPath)).toBe(true);
    const restoredPath = path.join(path.dirname(dbPath), 'restored.db');
    await copyFile(backupPath, restoredPath);
    const restored = await openDatabase(restoredPath);
    try {
      expect(await readUserVersion(restored)).toBe(9);
      const old = await restored.persona.findUniqueOrThrow({ where: { id: research.id } });
      expect(old).toMatchObject({ icon: 'compass', accent: 'teal' });
      const oldUser = await restored.persona.findUniqueOrThrow({ where: { id: user.id } });
      expect(oldUser).toMatchObject({ icon: 'target', accent: 'amber' });
      expect(await bootDatabase(restored, SCHEMA_SQL, restoredPath)).toBe('upgraded');
      expect(await readUserVersion(restored)).toBe(SCHEMA_VERSION);
      const normalized = await restored.persona.findUniqueOrThrow({ where: { id: research.id } });
      expect(normalized).toMatchObject({ icon: 'search', accent: 'ai' });
      const normalizedUser = await restored.persona.findUniqueOrThrow({ where: { id: user.id } });
      expect(normalizedUser).toMatchObject({ icon: 'sparkles', accent: 'neutral' });
    } finally {
      await restored.$disconnect();
    }

    // A second boot at head is a no-op (data-only migration idempotency).
    const again = await openDatabase(dbPath);
    try {
      await bootDatabase(again, SCHEMA_SQL, dbPath);
      const unchanged = await again.persona.findUniqueOrThrow({ where: { id: research.id } });
      expect(unchanged).toMatchObject({ icon: 'search', accent: 'ai' });
    } finally {
      await again.$disconnect();
    }
  });

  it('lifts a v8 profile to v9 by adding avatar and tags with [] defaults', async () => {
    const { client, dbPath } = await openFresh();
    await seedBuiltIns(client);
    // Simulate a v8 database: the ladder head before migration 009.
    await client.$executeRawUnsafe('ALTER TABLE "Persona" DROP COLUMN "avatar";');
    await client.$executeRawUnsafe('ALTER TABLE "Persona" DROP COLUMN "tags";');
    await client.$executeRawUnsafe('PRAGMA user_version = 8;');
    await client.$disconnect();

    const reopened = await openDatabase(dbPath);
    try {
      expect(await readUserVersion(reopened)).toBe(8);
      expect(await columnNames(reopened, 'Persona')).not.toEqual(
        expect.arrayContaining(['avatar', 'tags'])
      );
      expect(await bootDatabase(reopened, SCHEMA_SQL, dbPath)).toBe('upgraded');
      expect(await readUserVersion(reopened)).toBe(SCHEMA_VERSION);
      expect(await columnNames(reopened, 'Persona')).toEqual(
        expect.arrayContaining(['avatar', 'tags'])
      );

      const general = await reopened.persona.findUniqueOrThrow({
        where: { seedKey: 'desktop-general' },
      });
      expect(general.avatar).toBeNull();
      expect(general.tags).toEqual([]);
    } finally {
      await reopened.$disconnect();
    }
  });

  it('lifts a v7 profile (down + re-up) and keeps existing conversation rows byte-for-byte', async () => {
    const { client, dbPath } = await openFresh();
    const metadata = JSON.stringify({ systemPrompt: 'Legacy custom instructions', model: 'gpt-x' });
    await client.$executeRawUnsafe(
      `INSERT INTO "Conversation" ("id","title","updatedAt","metadata") VALUES ('conv-legacy','Legacy',CURRENT_TIMESTAMP,?);`,
      metadata
    );
    await client.$executeRawUnsafe(
      `INSERT INTO "Message" ("id","content","role","conversationId") VALUES ('msg-legacy','hello','user','conv-legacy');`
    );
    await client.$executeRawUnsafe(
      `INSERT INTO "AiCall" ("id","task","model","durationMs","outcome") VALUES ('call-legacy','chat','gpt-x',12,'ok');`
    );

    await downMigration008(client);
    await client.$executeRawUnsafe('PRAGMA user_version = 7;');
    await client.$disconnect();

    const reopened = await openDatabase(dbPath);
    try {
      expect(await readUserVersion(reopened)).toBe(7);
      expect(await bootDatabase(reopened, SCHEMA_SQL, dbPath)).toBe('upgraded');
      expect(await readUserVersion(reopened)).toBe(SCHEMA_VERSION);

      const conversation = await reopened.conversation.findUnique({ where: { id: 'conv-legacy' } });
      expect(conversation).toMatchObject({
        title: 'Legacy',
        metadata: { systemPrompt: 'Legacy custom instructions', model: 'gpt-x' },
        personaId: null,
        personaLocale: null,
        promptImportedAt: null,
      });
      expect(await reopened.message.count({ where: { id: 'msg-legacy' } })).toBe(1);
      const call = await reopened.aiCall.findUnique({ where: { id: 'call-legacy' } });
      expect(call).toMatchObject({ task: 'chat', personaId: null, promptHash: null });

      // Upgrades seed inside the migration; a fresh boot seeds through the service.
      expect(await reopened.persona.count()).toBe(BUILTIN_PERSONAS.length);
      expect(await reopened.personaVersion.count()).toBe(BUILTIN_PERSONAS.length);
      expect(await reopened.personaDefault.count({ where: { scope: 'built-in' } })).toBe(1);
    } finally {
      await reopened.$disconnect();
    }
  });

  it('lifts a v10 profile to v11 with PersonaMediaAsset, is idempotent and backs up before the lift', async () => {
    const { client, dbPath } = await openFresh();
    await downMigration011(client);
    await client.$executeRawUnsafe('PRAGMA user_version = 10;');
    await client.$disconnect();

    const reopened = await openDatabase(dbPath);
    try {
      expect(await tableNames(reopened)).not.toContain('PersonaMediaAsset');
      expect(await readUserVersion(reopened)).toBe(10);
      expect(await bootDatabase(reopened, SCHEMA_SQL, dbPath)).toBe('upgraded');
      expect(await readUserVersion(reopened)).toBe(SCHEMA_VERSION);
      expect(await tableNames(reopened)).toContain('PersonaMediaAsset');
      expect(await columnNames(reopened, 'PersonaMediaAsset')).toEqual(
        expect.arrayContaining([
          'id',
          'sha256',
          'kind',
          'contentType',
          'width',
          'height',
          'bytes',
          'thumbWidth',
          'thumbHeight',
          'thumbBytes',
          'thumbContentType',
        ])
      );
      // Idempotent second boot at head.
      expect(await bootDatabase(reopened, SCHEMA_SQL, dbPath)).toBe('upgraded');
      expect(await readUserVersion(reopened)).toBe(SCHEMA_VERSION);
    } finally {
      await reopened.$disconnect();
    }

    const backupPath = `${dbPath}.v10.bak`;
    expect(existsSync(backupPath)).toBe(true);
    const restoredPath = path.join(path.dirname(dbPath), 'restored-v10.db');
    await copyFile(backupPath, restoredPath);
    const restored = await openDatabase(restoredPath);
    try {
      expect(await readUserVersion(restored)).toBe(10);
      expect(await tableNames(restored)).not.toContain('PersonaMediaAsset');
    } finally {
      await restored.$disconnect();
    }
  });

  it('fresh boot seeds the built-ins through DatabaseService', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'persona-fresh-boot-'));
    process.env.DESKTOP_ASSISTANT_DATA_DIR = dir;
    aux.push(() => delete process.env.DESKTOP_ASSISTANT_DATA_DIR);
    const { DatabaseService } = await import('@main/services/DatabaseService');
    const service = new DatabaseService();
    try {
      await service.initialize();
      const client = service.getClient();
      expect(await client.persona.count()).toBe(3);
      expect(await client.personaVersion.count()).toBe(3);
      const defaults = await client.personaDefault.findMany();
      expect(defaults).toHaveLength(1);
      expect(defaults[0]).toMatchObject({ scope: 'built-in', ownerId: null });
      const general = await client.persona.findUnique({ where: { seedKey: 'desktop-general' } });
      expect(defaults[0].personaId).toBe(general?.id);
    } finally {
      await service.cleanup();
    }
  });
});

const aux: Array<() => void> = [];
afterEach(() => {
  while (aux.length) {
    aux.pop()?.();
  }
});

describe('plan 87d schema constraints', () => {
  it('enforces the scope/owner CHECK and the closed vocabularies', async () => {
    const { client } = await openFresh();
    try {
      await expect(
        client.persona.create({
          data: {
            key: 'bad-scope',
            scope: 'system',
            ownerId: null,
            name: 'Bad',
            nameNormalized: 'bad',
            createdAt: now(),
            updatedAt: now(),
          },
        })
      ).rejects.toThrow();

      await expect(
        createPersona(client, { scope: 'built-in', ownerId: 'local', name: 'Owned built-in' })
      ).rejects.toThrow();
      await expect(
        createPersona(client, { scope: 'user', ownerId: null, name: 'Unowned user' })
      ).rejects.toThrow();
      await expect(
        createPersona(client, { scope: 'user', ownerId: 'local', name: 'Bad status', status: 'live' })
      ).rejects.toThrow();
    } finally {
      await client.$disconnect();
    }
  });

  it('enforces the child-table closed vocabularies and version uniqueness', async () => {
    const { client } = await openFresh();
    try {
      const persona = await createPersona(client, { name: 'Vocab' });
      await expect(
        client.personaVersion.create({
          data: {
            personaId: persona.id,
            version: 1,
            templateEngine: 'nunjucks',
            contentHash: 'hash',
            createdAt: now(),
          },
        })
      ).rejects.toThrow();
      const version = await client.personaVersion.create({
        data: {
          personaId: persona.id,
          version: 1,
          templateEngine: 'restricted',
          contentHash: 'hash',
          createdAt: now(),
        },
      });
      await expect(
        client.personaVersion.create({
          data: { personaId: persona.id, version: 1, contentHash: 'other', createdAt: now() },
        })
      ).rejects.toThrow();
      await expect(
        client.personaLocale.create({
          data: { versionId: version.id, locale: 'en', name: 'Vocab', status: 'live', contentHash: 'hash' },
        })
      ).rejects.toThrow();
      await expect(
        client.personaToolRule.create({
          data: { versionId: version.id, toolKey: 'screenshot', mode: 'grant' },
        })
      ).rejects.toThrow();
      await expect(
        client.personaSkillDefault.create({
          data: { versionId: version.id, skillKey: 'chat', activation: 'auto' },
        })
      ).rejects.toThrow();
    } finally {
      await client.$disconnect();
    }
  });

  it('enforces the scoped partial uniques (keys, names) and frees a name after a tombstone', async () => {
    const { client } = await openFresh();
    try {
      await createPersona(client, {
        scope: 'built-in',
        ownerId: null,
        key: 'same-key',
        name: 'First built-in',
      });
      await expect(
        createPersona(client, { scope: 'built-in', ownerId: null, key: 'same-key', name: 'Second built-in' })
      ).rejects.toThrow();

      const first = await createPersona(client, { scope: 'user', ownerId: 'local', name: 'Work' });
      await expect(createPersona(client, { scope: 'user', ownerId: 'local', name: ' work ' })).rejects.toThrow();

      await client.persona.update({ where: { id: first.id }, data: { deletedAt: now() } });
      await expect(
        createPersona(client, { scope: 'user', ownerId: 'local', name: 'Work' })
      ).resolves.toBeTruthy();
    } finally {
      await client.$disconnect();
    }
  });

  it('allows one default per scope/owner', async () => {
    const { client } = await openFresh();
    try {
      const a = await createPersona(client, { name: 'A' });
      const b = await createPersona(client, { name: 'B' });
      await client.personaDefault.create({
        data: { scope: 'user', ownerId: 'local', personaId: a.id, createdAt: now() },
      });
      await expect(
        client.personaDefault.create({
          data: { scope: 'user', ownerId: 'local', personaId: b.id, createdAt: now() },
        })
      ).rejects.toThrow();

      await client.personaDefault.create({
        data: { scope: 'built-in', ownerId: null, personaId: a.id, createdAt: now() },
      });
      await expect(
        client.personaDefault.create({
          data: { scope: 'built-in', ownerId: null, personaId: b.id, createdAt: now() },
        })
      ).rejects.toThrow();
    } finally {
      await client.$disconnect();
    }
  });

  it('cascades child rows and the default when a persona is deleted', async () => {
    const { client } = await openFresh();
    try {
      const persona = await createPersona(client, { name: 'Cascade' });
      const version = await client.personaVersion.create({
        data: {
          personaId: persona.id,
          version: 1,
          promptTemplate: 'P',
          contentHash: 'hash',
          createdAt: now(),
        },
      });
      await client.personaLocale.create({
        data: { versionId: version.id, locale: 'en', name: 'Cascade', contentHash: 'hash' },
      });
      await client.personaToolRule.create({
        data: { versionId: version.id, toolKey: 'screenshot', mode: 'allow' },
      });
      await client.personaSkillDefault.create({
        data: { versionId: version.id, skillKey: 'chat', activation: 'off' },
      });
      await client.personaDefault.create({
        data: { scope: 'user', ownerId: 'local', personaId: persona.id, createdAt: now() },
      });

      await client.persona.delete({ where: { id: persona.id } });
      expect(await client.personaVersion.count()).toBe(0);
      expect(await client.personaLocale.count()).toBe(0);
      expect(await client.personaToolRule.count()).toBe(0);
      expect(await client.personaSkillDefault.count()).toBe(0);
      expect(await client.personaDefault.count()).toBe(0);
    } finally {
      await client.$disconnect();
    }
  });
});

describe('plan 87d built-in seed', () => {
  it('is idempotent and never overwrites an existing built-in row', async () => {
    const { client } = await openFresh();
    try {
      expect(await seedBuiltIns(client)).toBe(3);
      expect(await seedBuiltIns(client)).toBe(0);
      expect(await client.persona.count()).toBe(3);

      const general = await client.persona.findUniqueOrThrow({ where: { seedKey: BUILTIN_DEFAULT_SEED_KEY } });
      await client.persona.update({ where: { id: general.id }, data: { name: 'Owner renamed' } });
      expect(await seedBuiltIns(client)).toBe(0);
      const after = await client.persona.findUniqueOrThrow({ where: { id: general.id } });
      expect(after.name).toBe('Owner renamed');

      const versions = await client.personaVersion.findMany();
      expect(versions.map((row) => row.version)).toEqual([1, 1, 1]);
      expect(versions.every((row) => row.templateEngine === 'restricted')).toBe(true);
      expect(versions.every((row) => row.responseLanguage === 'auto')).toBe(true);
      expect(versions.every((row) => row.contentHash.length === 64)).toBe(true);

      const defaults = await client.personaDefault.findMany();
      expect(defaults).toHaveLength(1);
      expect(defaults[0]).toMatchObject({
        scope: 'built-in',
        ownerId: null,
        locked: false,
        personaId: general.id,
      });
    } finally {
      await client.$disconnect();
    }
  });

  it('seeds exactly the three named personas with no tool rules', async () => {
    const { client } = await openFresh();
    try {
      await seedBuiltIns(client);
      const personas = await client.persona.findMany({ orderBy: { seedKey: 'asc' } });
      expect(personas.map((row) => row.seedKey)).toEqual([
        'desktop-focus',
        'desktop-general',
        'desktop-research',
      ]);
      expect(personas.every((row) => row.scope === 'built-in' && row.ownerId === null)).toBe(true);
      expect(await client.personaToolRule.count()).toBe(0);
      expect(await client.personaSkillDefault.count()).toBe(0);
    } finally {
      await client.$disconnect();
    }
  });

  it('seeds contract-valid icon and accent tokens with distinct identities', async () => {
    const { client } = await openFresh();
    try {
      await seedBuiltIns(client);
      const bySeed = new Map(BUILTIN_PERSONAS.map((seed) => [seed.seedKey, seed]));
      for (const seed of BUILTIN_PERSONAS) {
        expect(CONTRACT_ICONS).toContain(seed.icon);
        expect(CONTRACT_ACCENTS).toContain(seed.accent);
      }
      const rows = await client.persona.findMany({ where: { scope: 'built-in' } });
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        expect(CONTRACT_ICONS).toContain(row.icon);
        expect(CONTRACT_ACCENTS).toContain(row.accent);
      }
      expect(bySeed.get('desktop-general')).toMatchObject({ icon: 'sparkles', accent: 'primary' });
      expect(bySeed.get('desktop-research')).toMatchObject({ icon: 'search', accent: 'ai' });
      expect(bySeed.get('desktop-focus')).toMatchObject({ icon: 'focus', accent: 'success' });
    } finally {
      await client.$disconnect();
    }
  });
});
