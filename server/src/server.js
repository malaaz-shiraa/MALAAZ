import { app, logger } from './app.js';
import { env } from './config/env.js';
import { disconnectDatabase } from './database/prisma.js';

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info({ port: env.PORT, host: env.HOST }, 'MALAZ API is listening');
});

let shuttingDown = false;

// Stop accepting connections, let in-flight requests finish (including
// serializable transactions), then release the database pool. A hard timeout
// keeps orchestrators from waiting forever on stuck keep-alive sockets.
function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutdown started');
  const timer = setTimeout(() => {
    logger.error(
      { timeoutMs: env.SHUTDOWN_TIMEOUT_MS },
      'shutdown timed out; forcing exit',
    );
    process.exit(1);
  }, env.SHUTDOWN_TIMEOUT_MS);
  timer.unref();
  server.close(async (error) => {
    if (error) logger.error({ err: error }, 'server close failed');
    try {
      await disconnectDatabase();
    } catch (disconnectError) {
      logger.error({ err: disconnectError }, 'database disconnect failed');
    }
    logger.info('shutdown complete');
    process.exit(error ? 1 : exitCode);
  });
  server.closeIdleConnections();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'uncaught exception');
  shutdown('uncaughtException', 1);
});
