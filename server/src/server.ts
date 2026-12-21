import http from 'node:http';
import { app } from './app';
import { config } from './config';
import { runMigrations } from './db/migrate';
import { pool } from './db/pool';
import { seedDatabase } from './db/seed';
import { logger } from './logger';

async function start() {
  await runMigrations(pool);
  await seedDatabase(pool, config);

  const server = http.createServer(app);

  server.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, 'Krikbuzz Live server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
