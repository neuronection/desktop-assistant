import type { PrismaClient } from 'generated/prisma/client';
import {
  isPersonaAccentToken,
  isPersonaIconToken,
  normalizePersonaAccentToken,
  normalizePersonaIconToken,
} from '@shared/personas';
import { BUILTIN_PERSONAS } from '../../ai/personas/seed';

/**
 * Persona icon/accent normalization (v9 -> v10): bring existing built-in
 * seed rows onto their contract tokens, then normalize any remaining
 * out-of-vocabulary user rows to the contract fallback
 * (`sparkles` / `neutral`).
 */
export const migration010 = {
  version: 10,
  name: 'persona-seed-icon-accent',
  notes: {
    'Persona.icon/accent': 'persona rows normalized to the contract vocabularies',
  },
  async run(prisma: PrismaClient): Promise<void> {
    for (const seed of BUILTIN_PERSONAS) {
      await prisma.persona.updateMany({
        where: { seedKey: seed.seedKey, scope: 'built-in' },
        data: { icon: seed.icon, accent: seed.accent },
      });
    }
    const rows = await prisma.persona.findMany({
      select: { id: true, icon: true, accent: true },
    });
    for (const row of rows) {
      if (isPersonaIconToken(row.icon) && isPersonaAccentToken(row.accent)) {
        continue;
      }
      await prisma.persona.update({
        where: { id: row.id },
        data: {
          icon: normalizePersonaIconToken(row.icon),
          accent: normalizePersonaAccentToken(row.accent),
        },
      });
    }
  },
};
