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
import { createRequireAuth, requireRole } from './middleware/auth';
import { createAuthRouter } from './routes/auth';
import { healthRouter } from './routes/health';
import { createMatchesRouter } from './routes/matches';
import { createAuthService } from './services/authService';
import { createMatchesService } from './services/matchesService';

export interface AppDeps {
  pool?: Pool;
  jwtSecret?: string;
  authRateLimiter?: RequestHandler;
}

export function createApp(deps: AppDeps = {}) {
  const dbPool = deps.pool ?? defaultPool;
  const jwtSecret = deps.jwtSecret ?? config.JWT_SECRET;

  const authService = createAuthService(dbPool, jwtSecret);
  const matchesService = createMatchesService(dbPool);
  const requireAuth = createRequireAuth(authService);

  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(pinoHttp({ logger }));

  // API routes
  app.use('/api', healthRouter);
  app.use('/api', createAuthRouter(authService, deps.authRateLimiter));
  app.use('/api', createMatchesRouter(matchesService));

  // Admin health check helper route (also used by role middleware tests)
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
