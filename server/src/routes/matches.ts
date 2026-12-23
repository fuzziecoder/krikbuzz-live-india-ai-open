import { Router } from 'express';
import { z } from 'zod';
import type { MatchesService } from '../services/matchesService';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1),
});

const sinceQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

export function createMatchesRouter(matchesService: MatchesService): Router {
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

  return router;
}
