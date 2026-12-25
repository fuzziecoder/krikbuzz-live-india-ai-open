import { Router } from 'express';
import type { AiStatusTracker } from '../services/aiStatus';

export function createAiRouter(aiStatus: AiStatusTracker): Router {
  const router = Router();

  router.get('/ai/status', (_req, res) => {
    res.status(200).json(aiStatus.getStatus());
  });

  return router;
}
