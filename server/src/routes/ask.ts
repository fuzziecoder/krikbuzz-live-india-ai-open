import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AskService } from '../services/askService';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1),
});

const askBodySchema = z.object({
  question: z.string().trim().min(1).max(300),
});

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

function readSessionId(headerVal: string | string[] | undefined): string {
  const raw = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length <= 128 ? trimmed : 'anon';
}

export function createAskRouter(
  askService: AskService,
  optionalAuth?: RequestHandler,
): Router {
  const router = Router();
  const authMw: RequestHandler = optionalAuth ?? ((_req, _res, next) => next());

  router.post('/matches/:id/ask', authMw, async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const { question } = askBodySchema.parse(req.body);
      const sessionId = readSessionId(req.headers['x-session-id']);
      const result = await askService.ask(id, question, {
        userId: req.user?.id ?? null,
        sessionId,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/matches/:id/ask/history', authMw, async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const { limit } = historyQuerySchema.parse(req.query);
      const sessionId = readSessionId(req.headers['x-session-id']);
      const history = await askService.getHistory({
        matchId: id,
        userId: req.user?.id ?? null,
        sessionId,
        limit,
      });
      res.status(200).json({ history });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
