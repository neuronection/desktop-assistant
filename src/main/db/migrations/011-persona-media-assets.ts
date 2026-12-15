import type { PrismaClient } from 'generated/prisma/client';

/**
 * Persona media assets (v10 -> v11, plan 253): metadata rows for local
 * content-addressed blobs stored under `<userData>/persona-media/`.
 * `Persona.avatar`/`Persona.tags` already carry optional `{ assetId }` refs;
 * this table validates kind/limits and lets cleanup/reclaim find metadata.
 * Additive and idempotent so a retried boot converges.
 */
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "PersonaMediaAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sha256" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "thumbWidth" INTEGER NOT NULL,
    "thumbHeight" INTEGER NOT NULL,
    "thumbBytes" INTEGER NOT NULL,
    "thumbContentType" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ("kind" IN ('avatar', 'tag')),
    CHECK (length("sha256") = 64)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PersonaMediaAsset_sha256_kind_key" ON "PersonaMediaAsset"("sha256", "kind")`,
  `CREATE INDEX IF NOT EXISTS "PersonaMediaAsset_kind_createdAt_idx" ON "PersonaMediaAsset"("kind", "createdAt")`,
] as const;

export const migration011 = {
  version: 11,
  name: 'persona-media-assets',
  notes: {
    'PersonaMediaAsset': 'content-addressed local persona media metadata (sha256 + kind)',
  },
  async run(prisma: PrismaClient): Promise<void> {
    for (const statement of STATEMENTS) {
      await prisma.$executeRawUnsafe(statement);
    }
  },
};

/** Round-trip helper for migration tests; not registered in MIGRATIONS. */
export async function downMigration011(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe('DROP TABLE IF EXISTS "PersonaMediaAsset";');
}
