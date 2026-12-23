import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Pool } from 'pg';
import pinoHttp from 'pino-http';
import { pool as defaultPool } from './db/pool';
import { AppError, errorHandler } from './errors';
import { logger } from './logger';
import { healthRouter } from './routes/health';
import { createMatchesRouter } from './routes/matches';
import { createMatchesService } from './services/matchesService';

export interface AppDeps {
  pool?: Pool;
}

export function createApp(deps: AppDeps = {}) {
  const dbPool = deps.pool ?? defaultPool;
  const matchesService = createMatchesService(dbPool);

  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(pinoHttp({ logger }));

  // API routes
  app.use('/api', healthRouter);
  app.use('/api', createMatchesRouter(matchesService));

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
