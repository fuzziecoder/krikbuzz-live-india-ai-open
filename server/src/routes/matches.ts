import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/auth';
import type { MatchesService } from '../services/matchesService';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1),
});

const sinceQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

export interface MatchesRouterOptions {
  requireAuth?: RequestHandler;
  onSimulate?: (matchId: string) => Promise<{ status: string; matchId: string }>;
  getWatchingCount?: (matchId: string) => number;
}

export function createMatchesRouter(
  matchesService: MatchesService,
  options: MatchesRouterOptions = {},
): Router {
  const router = Router();

  router.get('/matches', async (_req, res, next) => {
    try {
      const matches = await matchesService.listMatches();
      res.status(200).json({ matches });
    } catch (err) {
      next(err);
    }
  });

  router.get('/matches/:id/balls', async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const { since } = sinceQuerySchema.parse(req.query);
      const balls = await matchesService.getBallsSince(id, since);
      res.status(200).json({ balls });
    } catch (err) {
      next(err);
    }
  });

  router.get('/matches/:id/scoreboard', async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const scoreboard = await matchesService.getScoreboard(id);
      res.status(200).json({ scoreboard });
    } catch (err) {
      next(err);
    }
  });

  router.get('/matches/:id/stats', async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      // Verify match exists
      await matchesService.getScoreboard(id);
      const watching = options.getWatchingCount ? options.getWatchingCount(id) : 0;
      res.status(200).json({ matchId: id, watching });
    } catch (err) {
      next(err);
    }
  });

  if (options.requireAuth && options.onSimulate) {
    const onSimulate = options.onSimulate;
    router.post(
      '/matches/:id/simulate',
      options.requireAuth,
      requireRole('admin'),
      async (req, res, next) => {
        try {
          const { id } = matchIdParamSchema.parse(req.params);
          const result = await onSimulate(id);
          res.status(200).json(result);
        } catch (err) {
          next(err);
        }
      },
    );
  }

  return router;
}
