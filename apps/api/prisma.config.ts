import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile();
} catch {
  // No .env file: the variables come from the environment.
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Migrations need the role that owns the tables; `prisma generate` needs no database at all.
  datasource: { url: process.env.MIGRATION_DATABASE_URL ?? '' },
});
