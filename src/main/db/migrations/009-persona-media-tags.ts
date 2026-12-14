import type { PrismaClient } from 'generated/prisma/client';
import { addColumnIfMissing } from './columns';

/**
 * Persona media/tags (v8 -> v9): optional avatar + authored tag list.
 *
 * `Persona.avatar` is nullable JSON ({ dataUrl }, png/jpeg/webp <= 96 KiB
 * decoded); `Persona.tags` is a JSON array ([{ label, icon?, imageUrl? }], max
 * 8) defaulting to `[]` so existing rows read as "no tags". Both are additive
 * and idempotent (`addColumnIfMissing`) so a retried boot converges.
 */
const PERSONA_COLUMNS = [
  ['avatar', 'JSONB'],
  ['tags', "JSONB NOT NULL DEFAULT '[]'"],
] as const;

export const migration009 = {
  version: 9,
  name: 'persona-media-tags',
  notes: {
    'Persona.avatar': 'nullable JSON { dataUrl } (png/jpeg/webp, <= 96 KiB decoded)',
    'Persona.tags': "JSON array [{ label, icon?, imageUrl? }], default '[]'",
  },
  async run(prisma: PrismaClient): Promise<void> {
    for (const [column, definition] of PERSONA_COLUMNS) {
      await addColumnIfMissing(prisma, 'Persona', column, definition);
    }
  },
};
