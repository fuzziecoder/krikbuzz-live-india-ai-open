import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { createRateLimiter } from '../middleware/rateLimit';
import type { AuthService } from '../services/authService';

const signupSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6),
  name: z.string().trim().min(1).max(100),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export function createAuthRouter(
  authService: AuthService,
  rateLimiter: RequestHandler = createRateLimiter({ windowMs: 60_000, max: 30 }),
): Router {
  const router = Router();

  router.use('/auth', rateLimiter);

  router.post('/auth/signup', async (req, res, next) => {
    try {
      const body = signupSchema.parse(req.body);
      const result = await authService.signup(body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const result = await authService.login(body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
