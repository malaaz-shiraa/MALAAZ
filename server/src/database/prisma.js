import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';

import { env } from '../config/env.js';

// Constructing the client does not open a connection. Prisma connects lazily
// when the first query runs, which keeps imports free of network side effects.
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter });

export async function checkDatabaseConnection() {
  const rows = await prisma.$queryRaw`SELECT 1 AS result`;

  return rows[0]?.result === 1;
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}
