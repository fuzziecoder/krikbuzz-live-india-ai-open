import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { createRateLimiter } from '../middleware/rateLimit';
import type { ChatService } from '../services/chatService';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1),
});

const chatBodySchema = z.object({
  text: z.string().trim().min(1).max(280),
});

const chatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export function createChatRouter(
  chatService: ChatService,
  requireAuth: RequestHandler,
  rateLimiter: RequestHandler = createRateLimiter({
    windowMs: 10_000,
    max: 5,
    keyFn: (req) => (req.user ? `user:${req.user.id}` : req.ip || 'unknown'),
  }),
): Router {
  const router = Router();

  router.get('/matches/:id/chat', async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const { limit } = chatQuerySchema.parse(req.query);
      const messages = await chatService.getRecentMessages(id, limit);
      res.status(200).json({ messages });
    } catch (err) {
      next(err);
    }
  });

  router.post('/matches/:id/chat', requireAuth, rateLimiter, async (req, res, next) => {
    try {
      const { id } = matchIdParamSchema.parse(req.params);
      const { text } = chatBodySchema.parse(req.body);
      const message = await chatService.postMessage({
        matchId: id,
        userId: req.user!.id,
        userName: req.user!.name || req.user!.email,
        text,
      });
      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
