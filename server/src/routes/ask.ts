import { Router } from 'express';
import { z } from 'zod';
import type { AskService } from '../services/askService';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1),
});

const askBodySchema = z.object({
  question: z.string().trim().min(1).max(300),
});

export function createAskRouter(askService: AskService): Router {
  const router = Router();

  router.post('/matches/:id/ask', async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const { question } = askBodySchema.parse(req.body);
      const result = await askService.ask(id, question);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
