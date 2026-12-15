#!/usr/bin/env node
/**
 * Finish the generated SQLite bootstrap DDL (plan 87d).
 *
 * `prisma migrate diff` cannot express two things this schema needs:
 *   - partial unique indexes (`... WHERE scope = 'built-in' AND deletedAt IS NULL`),
 *   - table CHECK constraints.
 *
 * The pipeline is:
 *   prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script \
 *     | node scripts/generate-schema.mjs > src/main/resources/schema.sql
 *
 * The output is still one generated artifact: `schema.sql` is never edited by
 * hand. The partial uniques and CHECK constraints here are mirrored by
 * `src/main/db/migrations/008-personas.ts` (the v7 -> v8 lift) so a fresh boot
 * and an upgraded profile converge.
 */
import { readFileSync } from 'node:fs';

const CHECK_CONSTRAINTS = {
  Persona: [
    `CHECK ("scope" IN ('built-in', 'user'))`,
    `CHECK ("status" IN ('draft', 'published', 'archived'))`,
    `CHECK (("scope" = 'built-in' AND "ownerId" IS NULL) OR ("scope" = 'user' AND "ownerId" IS NOT NULL))`,
  ],
  PersonaVersion: [`CHECK ("templateEngine" IN ('restricted', 'jinja_sandboxed'))`],
  PersonaLocale: [
    `CHECK ("status" IN ('draft', 'published', 'superseded'))`,
    `CHECK ("source" IN ('authored', 'machine'))`,
  ],
  PersonaToolRule: [`CHECK ("mode" IN ('inherit', 'allow', 'deny'))`],
  PersonaSkillDefault: [`CHECK ("activation" IN ('always', 'available', 'manual', 'off'))`],
  PersonaDefault: [
    `CHECK ("scope" IN ('built-in', 'user'))`,
    `CHECK (("scope" = 'built-in' AND "ownerId" IS NULL) OR ("scope" = 'user' AND "ownerId" IS NOT NULL))`,
  ],
  PersonaMediaAsset: [
    `CHECK ("kind" IN ('avatar', 'tag'))`,
    `CHECK (length("sha256") = 64)`,
  ],
};

// `prisma generate` renders `Json @default("{}")` / `@default("[]")` as
// `DEFAULT {}` / `DEFAULT []` (invalid SQLite); they mean JSON text defaults.
const JSON_DEFAULTS = /"((?:variablesSchema|generationConfig|variables|tags))" JSONB NOT NULL DEFAULT (\{\}|\[\])/g;

const PARTIAL_UNIQUE_INDEXES = `
-- Plan 87d: partial uniques (Prisma @@unique cannot express the scope filter).
-- SQLite allows multiple NULLs in a unique index, so seedKey/legacySource...
-- already use their generated @unique indexes as partial uniques.
CREATE UNIQUE INDEX "Persona_scoped_builtin_key_key" ON "Persona"("key") WHERE "scope" = 'built-in' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Persona_scoped_user_key_key" ON "Persona"("ownerId", "key") WHERE "scope" = 'user' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Persona_scoped_builtin_name_key" ON "Persona"("nameNormalized") WHERE "scope" = 'built-in' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Persona_scoped_user_name_key" ON "Persona"("ownerId", "nameNormalized") WHERE "scope" = 'user' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "PersonaDefault_builtin_scope_key" ON "PersonaDefault"("scope") WHERE "scope" = 'built-in';
CREATE UNIQUE INDEX "PersonaDefault_user_owner_key" ON "PersonaDefault"("ownerId") WHERE "scope" = 'user';
`;

function injectChecks(sql) {
  let result = sql;
  for (const [table, checks] of Object.entries(CHECK_CONSTRAINTS)) {
    const pattern = new RegExp(`(CREATE TABLE "${table}" \\([\\s\\S]*?)\\n\\);`);
    if (!pattern.test(result)) {
      throw new Error(`generate-schema: table ${table} not found in prisma diff`);
    }
    result = result.replace(pattern, `$1,\n    ${checks.join(',\n    ')}\n);`);
  }
  return result;
}

const input = readFileSync(0, 'utf8');
const withDefaults = input.replace(JSON_DEFAULTS, `"$1" JSONB NOT NULL DEFAULT '$2'`);
const withChecks = injectChecks(withDefaults);
process.stdout.write(`${withChecks.trimEnd()}\n${PARTIAL_UNIQUE_INDEXES}`);
