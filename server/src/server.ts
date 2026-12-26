import http from 'node:http';
import { createApp } from './app';
import { config } from './config';
import { runMigrations } from './db/migrate';
import { pool, sanitizeDatabaseUrl } from './db/pool';
import { seedDatabase } from './db/seed';
import { logger } from './logger';
import { createPubSub } from './pubsub/pubsub';
import { AiStatusTracker } from './services/aiStatus';
import { BallSimulator } from './services/ballSimulator';
import { CommentaryQueue } from './services/commentaryQueue';
import { createLlmClient, isPlaceholderApiKey } from './services/llmClient';
import { createPredictionsService } from './services/predictionsService';
import { startDailyPruneJob } from './services/pruneService';
import { WsHub } from './ws/wsHub';

async function start() {
  const { port } = sanitizeDatabaseUrl(config.DATABASE_URL);
  if (port === '6543') {
    logger.fatal(
      'Transaction pooler (port 6543) does not support session-level advisory locks. Use the Supabase session pooler on port 5432.',
    );
    process.exit(1);
  }

  await runMigrations(pool);
  await seedDatabase(pool, config);

  const pubsub = createPubSub(config.REDIS_URL);
  const wsHub = new WsHub(pool, pubsub);
  const effectiveProvider = isPlaceholderApiKey(config.LLM_API_KEY) ? 'none' : config.LLM_PROVIDER;
  const aiStatus = new AiStatusTracker(effectiveProvider);
  const llmClient = createLlmClient(
    config.LLM_API_KEY,
    config.LLM_PROVIDER,
    config.LLM_MODEL_COMMENTARY,
  );
  const predictionsService = createPredictionsService(pool, wsHub);
  const commentaryQueue = new CommentaryQueue(pool, llmClient, wsHub, {
    model: config.LLM_MODEL_COMMENTARY,
    hasConnectedClients: (matchId) => wsHub.getClientCount(matchId) > 0,
    aiStatus,
  });
  const simulators = new Map<string, BallSimulator>();

  const onBall = async (ball: Parameters<WsHub['broadcastBall']>[0]) => {
    await wsHub.broadcastBall(ball);
    // Run prediction settlement and AI commentary strictly AFTER the ball broadcast.
    void predictionsService.processBallForScoring(ball).catch((err) => {
      logger.error({ err, matchId: ball.match_id, seq: ball.seq }, 'Prediction scoring failed');
    });
    commentaryQueue.enqueue(ball);
  };

  const app = createApp({
    pool,
    simulators,
    onBall,
    broadcaster: wsHub,
    getWatchingCount: (matchId) => wsHub.getClientCount(matchId),
    aiStatus,
    pubsub,
  });

  const demoSimulator = new BallSimulator({
    pool,
    matchId: 'demo',
    intervalMs: config.BALL_INTERVAL_MS,
    onBall,
    retryWhenLocked: true,
  });
  simulators.set('demo', demoSimulator);
  await demoSimulator.start();

  const pruneJob = startDailyPruneJob(pool, () => demoSimulator.hasAdvisoryLock());

  const server = http.createServer(app);
  wsHub.attachServer(server);

  server.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, 'Krikbuzz Live server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    pruneJob.stop();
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
