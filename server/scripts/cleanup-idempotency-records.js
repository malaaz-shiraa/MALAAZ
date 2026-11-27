import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { IDEMPOTENCY_RETENTION_DAYS } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';

const confirmation = '--confirm-idempotency-cleanup';

async function main() {
  if (!process.argv.includes(confirmation)) {
    throw new Error(
      `Cleanup requires the explicit ${confirmation} authorization flag`,
    );
  }
  const cutoff = new Date(
    Date.now() - IDEMPOTENCY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );
  const repository = createRequestsRepository(prisma);
  const result = await repository.deleteIdempotencyRecordsBefore(cutoff);
  console.log(
    `Idempotency cleanup completed: ${result.count} eligible record(s) removed; assistance requests were not deleted.`,
  );
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
