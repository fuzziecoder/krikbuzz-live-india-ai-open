import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type RequestHandler } from 'express';
import helmet from 'helmet';
import type { Pool } from 'pg';
import pinoHttp from 'pino-http';
import { config } from './config';
import { pool as defaultPool } from './db/pool';
import { AppError, errorHandler } from './errors';
import { logger } from './logger';
import { createOptionalAuth, createRequireAuth, requireRole } from './middleware/auth';
import { InMemoryPubSub, type PubSub } from './pubsub/pubsub';
import { findMatchById } from './repositories/matchesRepository';
import { createAiRouter } from './routes/ai';
import { createAskRouter } from './routes/ask';
import { createAuthRouter } from './routes/auth';
import { createChatRouter } from './routes/chat';
import { healthRouter } from './routes/health';
import { createMatchesRouter } from './routes/matches';
import { createPredictionsRouter } from './routes/predictions';
import { AiStatusTracker } from './services/aiStatus';
import { createAskService } from './services/askService';
import { createAuthService } from './services/authService';
import { BallSimulator } from './services/ballSimulator';
import { createChatService, type ChatBroadcaster } from './services/chatService';
import { createLlmClient, isPlaceholderApiKey, type LlmClient } from './services/llmClient';
import { createMatchesService } from './services/matchesService';
import { createPredictionsService } from './services/predictionsService';
import type { Ball } from './shared/types';

export interface AppDeps {
  pool?: Pool;
  jwtSecret?: string;
  authRateLimiter?: RequestHandler;
  chatRateLimiter?: RequestHandler;
  ballIntervalMs?: number;
  onBall?: (ball: Ball) => void | Promise<void>;
  simulators?: Map<string, BallSimulator>;
  llmClient?: LlmClient;
  broadcaster?: ChatBroadcaster;
  getWatchingCount?: (matchId: string) => number;
  aiStatus?: AiStatusTracker;
  pubsub?: PubSub;
}

export function createApp(deps: AppDeps = {}) {
  const dbPool = deps.pool ?? defaultPool;
  const jwtSecret = deps.jwtSecret ?? config.JWT_SECRET;
  const ballIntervalMs = deps.ballIntervalMs ?? config.BALL_INTERVAL_MS;
  const simulators = deps.simulators ?? new Map<string, BallSimulator>();
  const effectiveProvider = isPlaceholderApiKey(config.LLM_API_KEY) ? 'none' : config.LLM_PROVIDER;
  const aiStatus = deps.aiStatus ?? new AiStatusTracker(effectiveProvider);
  const pubsub = deps.pubsub ?? new InMemoryPubSub();
  const llmClient =
    deps.llmClient ??
    createLlmClient(config.LLM_API_KEY, config.LLM_PROVIDER, config.LLM_MODEL_COMMENTARY);

  const authService = createAuthService(dbPool, jwtSecret);
  const matchesService = createMatchesService(dbPool);
  const predictionsService = createPredictionsService(dbPool, deps.broadcaster);
  const chatService = createChatService(
    dbPool,
    llmClient,
    deps.broadcaster,
    config.LLM_MODEL_MODERATION,
  );
  const askService = createAskService(dbPool, llmClient, config.LLM_MODEL_ASK, aiStatus);
  const requireAuth = createRequireAuth(authService);
  const optionalAuth = createOptionalAuth(authService);

  const ensureSimulatorRunning = async (matchId: string) => {
    const match = await findMatchById(dbPool, matchId);
    if (!match) {
      throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
    }
    let sim = simulators.get(matchId);
    if (!sim) {
      sim = new BallSimulator({
        pool: dbPool,
        matchId,
        intervalMs: ballIntervalMs,
        onBall: deps.onBall,
      });
      simulators.set(matchId, sim);
    }
    await sim.start();
    return { status: 'running', matchId };
  };

  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(pinoHttp({ logger }));

  // API routes
  app.use('/api', healthRouter);
  app.get('/api/pubsub/status', (_req, res) => {
    res.status(200).json(pubsub.getStatus());
  });
  app.use('/api', createAuthRouter(authService, deps.authRateLimiter));
  app.use(
    '/api',
    createMatchesRouter(matchesService, {
      requireAuth,
      onSimulate: ensureSimulatorRunning,
      getWatchingCount: deps.getWatchingCount,
    }),
  );
  app.use('/api', createPredictionsRouter(predictionsService, requireAuth));
  app.use('/api', createChatRouter(chatService, requireAuth, deps.chatRateLimiter));
  app.use('/api', createAskRouter(askService, optionalAuth));
  app.use('/api', createAiRouter(aiStatus));

  // Admin health check helper route
  app.get('/api/admin/ping', requireAuth, requireRole('admin'), (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use('/api', (_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'API route not found'));
  });

  // Serve client build if present, with SPA index.html fallback
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  const indexHtmlPath = path.join(clientDistDir, 'index.html');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (_req, res, next) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
        return;
      }
      next();
    });
  }

  app.use(errorHandler);

  return app;
}

export const app = createApp();
