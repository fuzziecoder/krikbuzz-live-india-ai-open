import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from './app';
import { loadConfig } from './config';

describe('GET /api/health', () => {
  it('returns status ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('returns structured 404 for unknown api routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });
});

describe('loadConfig', () => {
  it('fails fast when required env vars are missing', () => {
    expect(() => loadConfig({} as NodeJS.ProcessEnv)).toThrow(/Invalid environment configuration/);
  });

  it('defaults BALL_INTERVAL_MS to 3000', () => {
    const cfg = loadConfig({
      PORT: '4000',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/krikbuzz',
      JWT_SECRET: 'secret',
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'password',
      LLM_API_KEY: 'key',
    } as NodeJS.ProcessEnv);
    expect(cfg.BALL_INTERVAL_MS).toBe(3000);
    expect(cfg.REDIS_URL).toBeUndefined();
  });
});
