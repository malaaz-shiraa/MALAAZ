import {
  checkDatabaseConnection,
  disconnectDatabase,
} from '../src/database/prisma.js';

try {
  const isConnected = await checkDatabaseConnection();

  if (!isConnected) {
    throw new Error('Unexpected connectivity response');
  }

  console.log('Database connectivity check passed.');
} catch {
  // Deliberately omit the original error because database drivers may include
  // connection details in error messages.
  console.error('Database connectivity check failed.');
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
