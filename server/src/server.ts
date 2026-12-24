import http from 'node:http';
import { createApp } from './app';
import { config } from './config';
import { runMigrations } from './db/migrate';
import { pool } from './db/pool';
import { seedDatabase } from './db/seed';
import { logger } from './logger';
import { createPubSub } from './pubsub/pubsub';
import { BallSimulator } from './services/ballSimulator';
import { createPredictionsService } from './services/predictionsService';
import { WsHub } from './ws/wsHub';

async function start() {
  await runMigrations(pool);
  await seedDatabase(pool, config);

  const pubsub = createPubSub(config.REDIS_URL);
  const wsHub = new WsHub(pool, pubsub);
  const predictionsService = createPredictionsService(pool, wsHub);
  const simulators = new Map<string, BallSimulator>();

  const onBall = async (ball: Parameters<WsHub['broadcastBall']>[0]) => {
    await wsHub.broadcastBall(ball);
    // Run prediction settlement strictly AFTER the ball broadcast.
    void predictionsService.processBallForScoring(ball).catch((err) => {
      logger.error({ err, matchId: ball.match_id, seq: ball.seq }, 'Prediction scoring failed');
    });
  };

  const app = createApp({ pool, simulators, onBall, broadcaster: wsHub });

  const demoSimulator = new BallSimulator({
    pool,
    matchId: 'demo',
    intervalMs: config.BALL_INTERVAL_MS,
    onBall,
  });
  simulators.set('demo', demoSimulator);
  await demoSimulator.start();

  const server = http.createServer(app);
  wsHub.attachServer(server);

  server.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, 'Krikbuzz Live server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    for (const sim of simulators.values()) {
      await sim.stop();
    }
    await wsHub.close();
    await pubsub.close();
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
