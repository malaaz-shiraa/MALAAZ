// Test-only maintenance for append-only tables. Integration tests create
// their own rows and must remove them afterwards; the immutability triggers
// are disabled for that cleanup only, and only on the isolated rehearsal
// database. Table and trigger names are fixed constants, never input.

export const REHEARSAL_DATABASE = 'malaz_migration_rehearsal';

export const REQUEST_HISTORY_TRIGGERS = Object.freeze([
  ['request_status_history', 'request_status_history_immutable'],
  ['request_assignment_history', 'request_assignment_history_immutable'],
  ['request_priority_overrides', 'request_priority_overrides_immutable'],
]);

export async function assertRehearsalDatabase(prisma) {
  const rows = await prisma.$queryRaw`SELECT current_database() AS name`;
  if (rows[0]?.name !== REHEARSAL_DATABASE)
    throw new Error(
      `database tests and trigger maintenance require ${REHEARSAL_DATABASE}`,
    );
}

export async function withTriggersDisabled(prisma, triggers, operation) {
  await assertRehearsalDatabase(prisma);
  for (const [table, trigger] of triggers)
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "${table}" DISABLE TRIGGER "${trigger}"`,
    );
  try {
    return await operation();
  } finally {
    for (const [table, trigger] of triggers)
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "${table}" ENABLE TRIGGER "${trigger}"`,
      );
  }
}
