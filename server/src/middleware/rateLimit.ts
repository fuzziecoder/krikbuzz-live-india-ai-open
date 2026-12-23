import type { NextFunction, Request, Response } from 'express';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyFn?: (req: Request) => string;
}

export function createRateLimiter(options: RateLimitOptions) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = options.keyFn ? options.keyFn(req) : req.ip || 'unknown';
    const cutoff = now - options.windowMs;

    const timestamps = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (timestamps.length >= options.max) {
      const oldest = timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests, please try again later',
        },
      });
      return;
    }

    timestamps.push(now);
    hits.set(key, timestamps);
    next();
  };
}
