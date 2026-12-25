import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createRateLimiter } from '../middleware/rateLimit';
import { createInMemoryPool } from '../test/inMemoryPg';

const TEST_SECRET = 'test-jwt-secret';

describe('auth, roles, and rate limiting', () => {
  it('signs up a fan, ignores role in body, normalizes email, and returns token + user shape', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool, jwtSecret: TEST_SECRET });

    const res = await request(app).post('/api/auth/signup').send({
      email: 'FanUser@Example.COM',
      password: 'password123',
      name: 'Virat Fan',
      role: 'admin',
    });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toEqual({
      id: 1,
      email: 'fanuser@example.com',
      name: 'Virat Fan',
      role: 'fan',
    });
  });

  it('returns 409 on duplicate email signup', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool, jwtSecret: TEST_SECRET });

    await request(app).post('/api/auth/signup').send({
      email: 'dup@example.com',
      password: 'password123',
      name: 'First',
    });

    const dup = await request(app).post('/api/auth/signup').send({
      email: 'DUP@example.com',
      password: 'password123',
      name: 'Second',
    });

    expect(dup.status).toBe(409);
    expect(dup.body).toEqual({
      error: {
        code: 'EMAIL_EXISTS',
        message: 'Email already registered',
      },
    });
  });

  it('logs in with valid credentials and returns generic invalid credentials on failure', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool, jwtSecret: TEST_SECRET });

    await request(app).post('/api/auth/signup').send({
      email: 'user@example.com',
      password: 'password123',
      name: 'Fan',
    });

    const ok = await request(app).post('/api/auth/login').send({
      email: 'USER@example.com',
      password: 'password123',
    });
    expect(ok.status).toBe(200);
    expect(typeof ok.body.token).toBe('string');
    expect(ok.body.user.email).toBe('user@example.com');

    const badPass = await request(app).post('/api/auth/login').send({
      email: 'user@example.com',
      password: 'wrong-password',
    });
    expect(badPass.status).toBe(401);
    expect(badPass.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'invalid credentials',
      },
    });

    const unknownEmail = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'password123',
    });
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'invalid credentials',
      },
    });
  });

  it('enforces 401 on missing/tampered/expired token and 403 for fan on admin route', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool, jwtSecret: TEST_SECRET });

    const noToken = await request(app).get('/api/admin/ping');
    expect(noToken.status).toBe(401);

    const tampered = await request(app)
      .get('/api/admin/ping')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(tampered.status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: '1', email: 'admin@example.com', name: 'Admin', role: 'admin' },
      TEST_SECRET,
      { algorithm: 'HS256', expiresIn: -10 },
    );
    const expiredRes = await request(app)
      .get('/api/admin/ping')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);

    const signupRes = await request(app).post('/api/auth/signup').send({
      email: 'fan@example.com',
      password: 'password123',
      name: 'Fan',
    });
    const fanForbidden = await request(app)
      .get('/api/admin/ping')
      .set('Authorization', `Bearer ${signupRes.body.token}`);
    expect(fanForbidden.status).toBe(403);

    // Seed an admin directly in the test DB and log in
    const adminHash = await bcrypt.hash('adminpass', 4);
    await pool.query(
      'INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, $3, $4)',
      ['admin@krikbuzz.local', adminHash, 'Admin', 'admin'],
    );
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@krikbuzz.local',
      password: 'adminpass',
    });
    const adminOk = await request(app)
      .get('/api/admin/ping')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(adminOk.status).toBe(200);
    expect(adminOk.body).toEqual({ ok: true });
  });

  it('rate limits auth routes with 429 and Retry-After', async () => {
    const pool = createInMemoryPool();
    const app = createApp({
      pool,
      jwtSecret: TEST_SECRET,
      authRateLimiter: createRateLimiter({ windowMs: 10_000, max: 2 }),
    });

    await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'x' });
    await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'x' });
    const limited = await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'x' });

    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('returns 503 DATABASE_UNAVAILABLE when the database fails during login', async () => {
    const failingPool = {
      query: async () => {
        const err = new Error('quota exceeded') as Error & { code?: string };
        err.name = 'DatabaseError';
        err.code = '53000';
        throw err;
      },
    } as unknown as ReturnType<typeof createInMemoryPool>;

    const app = createApp({ pool: failingPool, jwtSecret: TEST_SECRET });
    const res = await request(app).post('/api/auth/login').send({
      email: 'user@example.com',
      password: 'password123',
    });

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database temporarily unavailable',
      },
    });
  });
});
