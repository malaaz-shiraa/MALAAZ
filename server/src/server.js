import { app } from './app.js';
import { env } from './config/env.js';
import { disconnectDatabase } from './database/prisma.js';

const server = app.listen(env.PORT, () => {
  console.log(`MALAZ API is listening on http://localhost:${env.PORT}`);
});

function shutdown(signal) {
  console.log(`${signal} received. Closing the server.`);
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
