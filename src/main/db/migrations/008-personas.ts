import type { PrismaClient } from 'generated/prisma/client';
import { seedBuiltIns } from '../../ai/personas/seed';
import { addColumnIfMissing } from './columns';

/**
 * Plan 87d (v7 -> v8): local personas.
 *
 * Six new tables (scoped identity + immutable versions/locales/tool intent/
 * skill defaults + per-scope default), the conversation pin and the turn
 * attribution columns. The ladder is forward-only: `run` is the only step boot
 * ever calls. `down` exists for the migration round-trip test (a real rollback
 * restores the pre-upgrade `.bak`), and is deliberately not registered in
 * `MIGRATIONS`.
 *
 * Partial unique indexes and CHECK constraints cannot be expressed in
 * `prisma/schema.prisma`; they are duplicated in scripts/generate-schema.mjs so
 * a fresh boot and an upgraded profile converge. `Conversation.metadata.systemPrompt`
 * is untouched — the one-time import is lazy (T2).
 */

const TABLES = [
  `CREATE TABLE IF NOT EXISTS "Persona" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "seedKey" TEXT,
    "scope" TEXT NOT NULL,
    "ownerId" TEXT,
    "name" TEXT NOT NULL,
    "nameNormalized" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "icon" TEXT NOT NULL DEFAULT 'sparkles',
    "accent" TEXT NOT NULL DEFAULT 'neutral',
    "status" TEXT NOT NULL DEFAULT 'published',
    "deletedAt" DATETIME,
    "currentVersionId" TEXT,
    "forkedFromId" TEXT,
    "copyable" BOOLEAN NOT NULL DEFAULT true,
    "importedFromConversationId" TEXT,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CHECK ("scope" IN ('built-in', 'user')),
    CHECK ("status" IN ('draft', 'published', 'archived')),
    CHECK (("scope" = 'built-in' AND "ownerId" IS NULL) OR ("scope" = 'user' AND "ownerId" IS NOT NULL))
)`,
  `CREATE TABLE IF NOT EXISTS "PersonaVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "personaId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "defaultLocale" TEXT NOT NULL DEFAULT 'en',
    "promptTemplate" TEXT NOT NULL DEFAULT '',
    "templateEngine" TEXT NOT NULL DEFAULT 'restricted',
    "variablesSchema" JSONB NOT NULL DEFAULT '{}',
    "responseLanguage" TEXT NOT NULL DEFAULT 'auto',
    "languageNotes" TEXT NOT NULL DEFAULT '',
    "generationConfig" JSONB NOT NULL DEFAULT '{}',
    "contentHash" TEXT NOT NULL,
    "publishedAt" DATETIME,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PersonaVersion_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "Persona" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("templateEngine" IN ('restricted', 'jinja_sandboxed'))
)`,
  `CREATE TABLE IF NOT EXISTS "PersonaLocale" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "versionId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "languageNotes" TEXT NOT NULL DEFAULT '',
    "promptTemplate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'published',
    "source" TEXT NOT NULL DEFAULT 'authored',
    "sourceHash" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" DATETIME,
    "contentHash" TEXT NOT NULL,
    CONSTRAINT "PersonaLocale_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PersonaVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("status" IN ('draft', 'published', 'superseded')),
    CHECK ("source" IN ('authored', 'machine'))
)`,
  `CREATE TABLE IF NOT EXISTS "PersonaToolRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "versionId" TEXT NOT NULL,
    "toolKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'inherit',
    "configProfileId" TEXT,
    CONSTRAINT "PersonaToolRule_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PersonaVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("mode" IN ('inherit', 'allow', 'deny'))
)`,
  `CREATE TABLE IF NOT EXISTS "PersonaSkillDefault" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "versionId" TEXT NOT NULL,
    "skillKey" TEXT NOT NULL,
    "skillVersionId" TEXT,
    "activation" TEXT NOT NULL DEFAULT 'off',
    "variables" JSONB NOT NULL DEFAULT '{}',
    "priority" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PersonaSkillDefault_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PersonaVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("activation" IN ('always', 'available', 'manual', 'off'))
)`,
  `CREATE TABLE IF NOT EXISTS "PersonaDefault" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "ownerId" TEXT,
    "personaId" TEXT NOT NULL,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PersonaDefault_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "Persona" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("scope" IN ('built-in', 'user')),
    CHECK (("scope" = 'built-in' AND "ownerId" IS NULL) OR ("scope" = 'user' AND "ownerId" IS NOT NULL))
)`,
] as const;

const CONVERSATION_COLUMNS = [
  ['personaId', 'TEXT'],
  ['personaLocale', 'TEXT'],
  ['promptImportedAt', 'DATETIME'],
] as const;

const AI_CALL_COLUMNS = [
  ['personaId', 'TEXT'],
  ['personaVersionId', 'TEXT'],
  ['personaLocale', 'TEXT'],
  ['promptHash', 'TEXT'],
  ['skillVersionIds', 'JSONB'],
  ['boundToolKeys', 'JSONB'],
  ['toolPolicyHash', 'TEXT'],
  ['fallbackFrom', 'TEXT'],
  ['fallbackTo', 'TEXT'],
] as const;

const INDEXES = [
  `CREATE UNIQUE INDEX IF NOT EXISTS "Persona_seedKey_key" ON "Persona"("seedKey")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Persona_importedFromConversationId_key" ON "Persona"("importedFromConversationId")`,
  `CREATE INDEX IF NOT EXISTS "Persona_scope_status_idx" ON "Persona"("scope", "status")`,
  `CREATE INDEX IF NOT EXISTS "Persona_ownerId_status_idx" ON "Persona"("ownerId", "status")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PersonaVersion_personaId_version_key" ON "PersonaVersion"("personaId", "version")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PersonaLocale_versionId_locale_revision_key" ON "PersonaLocale"("versionId", "locale", "revision")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PersonaToolRule_versionId_toolKey_key" ON "PersonaToolRule"("versionId", "toolKey")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PersonaSkillDefault_versionId_skillKey_key" ON "PersonaSkillDefault"("versionId", "skillKey")`,
  `CREATE INDEX IF NOT EXISTS "Conversation_personaId_idx" ON "Conversation"("personaId")`,
  // Partial uniques: scope-scoped, ignoring tombstones so a name/key can be
  // reused after a user persona is archived.
  `CREATE UNIQUE INDEX IF NOT EXISTS "Persona_scoped_builtin_key_key" ON "Persona"("key") WHERE "scope" = 'built-in' AND "deletedAt" IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Persona_scoped_user_key_key" ON "Persona"("ownerId", "key") WHERE "scope" = 'user' AND "deletedAt" IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Persona_scoped_builtin_name_key" ON "Persona"("nameNormalized") WHERE "scope" = 'built-in' AND "deletedAt" IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Persona_scoped_user_name_key" ON "Persona"("ownerId", "nameNormalized") WHERE "scope" = 'user' AND "deletedAt" IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PersonaDefault_builtin_scope_key" ON "PersonaDefault"("scope") WHERE "scope" = 'built-in'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PersonaDefault_user_owner_key" ON "PersonaDefault"("ownerId") WHERE "scope" = 'user'`,
] as const;

export const migration008 = {
  version: 8,
  name: 'personas',
  notes: {
    'Persona_scoped_*': 'one live key/name per scope (partial unique; tombstones free the name)',
    'PersonaDefault_*': 'one default per scope/owner (partial unique)',
    'Conversation(personaId)': 'conversation pin lookup and cleanup scans',
  },
  async run(prisma: PrismaClient): Promise<void> {
    for (const statement of TABLES) {
      await prisma.$executeRawUnsafe(statement);
    }
    for (const [column, definition] of CONVERSATION_COLUMNS) {
      await addColumnIfMissing(prisma, 'Conversation', column, definition);
    }
    for (const [column, definition] of AI_CALL_COLUMNS) {
      await addColumnIfMissing(prisma, 'AiCall', column, definition);
    }
    for (const statement of INDEXES) {
      await prisma.$executeRawUnsafe(statement);
    }
    // The generated Prisma client's Persona model now includes the v9
    // avatar/tags columns; ensure they exist before seeding a v7 lift.
    // Migration 009 remains the idempotent ladder step for v8 profiles.
    await addColumnIfMissing(prisma, 'Persona', 'avatar', 'JSONB');
    await addColumnIfMissing(prisma, 'Persona', 'tags', "JSONB NOT NULL DEFAULT '[]'");
    // Idempotent by seedKey: an existing built-in (never a user row) is left
    // exactly as it is, so a re-run after an owner edit or version bump is safe.
    await seedBuiltIns(prisma);
  },
};

/**
 * Test-only reverse of `run` (the shipped ladder is forward-only). The
 * round-trip test drops the objects in child -> parent order, then re-applies
 * the ladder on a scratch database.
 */
export async function downMigration008(prisma: PrismaClient): Promise<void> {
  const drop = async (statement: string): Promise<void> => {
    await prisma.$executeRawUnsafe(statement);
  };
  for (const index of [
    'PersonaDefault_user_owner_key',
    'PersonaDefault_builtin_scope_key',
    'Persona_scoped_user_name_key',
    'Persona_scoped_builtin_name_key',
    'Persona_scoped_user_key_key',
    'Persona_scoped_builtin_key_key',
    'Conversation_personaId_idx',
  ]) {
    await drop(`DROP INDEX IF EXISTS "${index}"`);
  }
  for (const table of [
    'PersonaDefault',
    'PersonaSkillDefault',
    'PersonaToolRule',
    'PersonaLocale',
    'PersonaVersion',
    'Persona',
  ]) {
    await drop(`DROP TABLE IF EXISTS "${table}"`);
  }
  const dropColumnIfExists = async (table: string, column: string): Promise<void> => {
    const rows = await prisma.$queryRawUnsafe<Array<{ name: string }>>(`PRAGMA table_info("${table}");`);
    if (!rows.some((row) => row.name === column)) {
      return;
    }
    await drop(`ALTER TABLE "${table}" DROP COLUMN "${column}"`);
  };
  for (const [column] of CONVERSATION_COLUMNS) {
    await dropColumnIfExists('Conversation', column);
  }
  for (const [column] of AI_CALL_COLUMNS) {
    await dropColumnIfExists('AiCall', column);
  }
}
