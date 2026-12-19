import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  // Prisma 7's migrate diff silently outputs nothing when the config has no
  // datasource URL (e.g. CI without .env); fall back to a harmless local
  // SQLite path for schema-only commands (generate/diff never touch it).
  datasource: { url: process.env.DATABASE_URL ?? 'file:./dev.db' },
});
