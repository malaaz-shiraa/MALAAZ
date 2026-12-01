import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  // Migrations run as the table owner. The API itself connects with a
  // least-privilege role (DATABASE_URL) that cannot alter or disable the
  // immutability triggers (see scripts/sql/runtime-role.sql). When no
  // separate owner URL is configured, DATABASE_URL is used as before.
  datasource: {
    url: process.env.MALAZ_MIGRATION_DATABASE_URL || env('DATABASE_URL'),
  },
});
