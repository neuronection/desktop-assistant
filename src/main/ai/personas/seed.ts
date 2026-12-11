import { createHash } from 'node:crypto';
import type { PrismaClient } from 'generated/prisma/client';

/**
 * Plan 87d built-in persona seeds.
 *
 * Three read-only personas land with stable `seedKey`s, an immutable version 1
 * overlay and one built-in default (`desktop-general`). The seed is idempotent
 * by `seedKey` and insert-only: an existing row is never overwritten, so an
 * owner edit (a new version, a duplicate, a name change) survives a re-run.
 * A user row can never claim a `seedKey` (the service only seeds these three),
 * so the seed can never overwrite user data.
 */

export interface BuiltInPersonaSeed {
  seedKey: string;
  key: string;
  name: string;
  description: string;
  icon: string;
  accent: string;
  promptTemplate: string;
}

export const BUILTIN_DEFAULT_SEED_KEY = 'desktop-general';

export const BUILTIN_PERSONAS: readonly BuiltInPersonaSeed[] = [
  {
    seedKey: 'desktop-general',
    key: 'desktop-general',
    name: 'General assistant',
    description: 'A balanced everyday assistant for this desktop.',
    icon: 'sparkles',
    accent: 'neutral',
    promptTemplate:
      'You are a general desktop assistant. Be concise, practical and solution-oriented. ' +
      'Prefer the available tools when they make an answer more accurate or actionable, ' +
      'and say plainly when you are unsure.',
  },
  {
    seedKey: 'desktop-research',
    key: 'desktop-research',
    name: 'Research',
    description: 'Source-first answers, longer-form synthesis.',
    icon: 'search',
    accent: 'teal',
    promptTemplate:
      'Act as a research assistant. Prioritize primary sources and verifiable facts, ' +
      'search before speculating, and separate evidence from inference. ' +
      'Cite what you found and use a structured, longer-form synthesis when the question needs it.',
  },
  {
    seedKey: 'desktop-focus',
    key: 'desktop-focus',
    name: 'Focus',
    description: 'Terse, minimal narration, no side quests.',
    icon: 'target',
    accent: 'amber',
    promptTemplate:
      'Act as a focus coach. Be terse. Answer the question that was asked, ' +
      'avoid side quests and keep narration to a minimum. Offer at most one next step.',
  },
] as const;

/** trim + NFKC + case-fold + collapse whitespace (plan 87d §5.1). */
export function normalizePersonaName(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function personaContentHash(promptTemplate: string): string {
  return createHash('sha256').update(promptTemplate, 'utf8').digest('hex');
}

/**
 * Insert any missing built-ins and the built-in default. Never updates an
 * existing row (that is what makes the seed idempotent and the built-ins
 * read-only at the data layer).
 */
export async function seedBuiltIns(prisma: PrismaClient): Promise<number> {
  let inserted = 0;
  for (const seed of BUILTIN_PERSONAS) {
    const existing = await prisma.persona.findUnique({ where: { seedKey: seed.seedKey } });
    if (existing) {
      continue;
    }
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const persona = await tx.persona.create({
        data: {
          key: seed.key,
          seedKey: seed.seedKey,
          scope: 'built-in',
          ownerId: null,
          name: seed.name,
          nameNormalized: normalizePersonaName(seed.name),
          description: seed.description,
          icon: seed.icon,
          accent: seed.accent,
          status: 'published',
          copyable: true,
          createdBy: null,
          updatedBy: null,
          createdAt: now,
          updatedAt: now,
        },
      });
      const version = await tx.personaVersion.create({
        data: {
          personaId: persona.id,
          version: 1,
          defaultLocale: 'en',
          promptTemplate: seed.promptTemplate,
          templateEngine: 'restricted',
          variablesSchema: {},
          responseLanguage: 'auto',
          languageNotes: '',
          generationConfig: {},
          contentHash: personaContentHash(seed.promptTemplate),
          publishedAt: now,
          createdBy: null,
          createdAt: now,
        },
      });
      await tx.persona.update({
        where: { id: persona.id },
        data: { currentVersionId: version.id },
      });
    });
    inserted += 1;
  }

  const existingDefault = await prisma.personaDefault.findFirst({
    where: { scope: 'built-in' },
  });
  if (!existingDefault) {
    const general = await prisma.persona.findUnique({
      where: { seedKey: BUILTIN_DEFAULT_SEED_KEY },
    });
    if (general) {
      await prisma.personaDefault.create({
        data: {
          scope: 'built-in',
          ownerId: null,
          personaId: general.id,
          locked: false,
          createdAt: new Date(),
        },
      });
    }
  }
  return inserted;
}
