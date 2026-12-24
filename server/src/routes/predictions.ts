import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { PredictionsService } from '../services/predictionsService';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1),
});

const submitPredictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(0),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export function createPredictionsRouter(
  predictionsService: PredictionsService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();

  router.post('/matches/:id/predictions', requireAuth, async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const body = submitPredictionSchema.parse(req.body);
      const prediction = await predictionsService.submitPrediction({
        userId: req.user!.id,
        matchId: id,
        innings: body.innings,
        over: body.over,
        bucket: body.bucket,
      });
      res.status(201).json({ prediction });
    } catch (err) {
      next(err);
    }
  });

  router.get('/matches/:id/leaderboard', async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const leaderboard = await predictionsService.getLeaderboard(id);
      res.status(200).json({ leaderboard });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
