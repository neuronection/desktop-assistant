import type { PrismaClient } from 'generated/prisma/client';
import { BUILTIN_PERSONAS } from '../../ai/personas/seed';

/**
 * Persona seed icon/accent normalization (v9 -> v10): bring existing built-in
 * seed rows onto the contract icon/accent vocabularies. User rows are untouched.
 */
export const migration010 = {
  version: 10,
  name: 'persona-seed-icon-accent',
  notes: {
    'Persona.icon/accent': 'built-in seed rows normalized to the contract vocabularies',
  },
  async run(prisma: PrismaClient): Promise<void> {
    for (const seed of BUILTIN_PERSONAS) {
      await prisma.persona.updateMany({
        where: { seedKey: seed.seedKey, scope: 'built-in' },
        data: { icon: seed.icon, accent: seed.accent },
      });
    }
  },
};
