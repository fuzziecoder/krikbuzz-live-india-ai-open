import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { scorePrediction } from '../domain/predictions';
import { insertBall } from '../repositories/ballsRepository';
import { settleOverPredictions } from '../repositories/predictionsRepository';
import { createInMemoryPool } from '../test/inMemoryPg';
import { createPredictionsService } from './predictionsService';

const TEST_SECRET = 'test-jwt-secret';

describe('predictions and leaderboard', () => {
  it('scorePrediction scores exact=10, adjacent=3, far=0 across boundaries 5/6 and 10/11', () => {
    expect(scorePrediction('0-5', 5)).toBe(10);
    expect(scorePrediction('0-5', 6)).toBe(3);
    expect(scorePrediction('0-5', 11)).toBe(0);
    expect(scorePrediction('6-10', 6)).toBe(10);
    expect(scorePrediction('6-10', 10)).toBe(10);
    expect(scorePrediction('6-10', 5)).toBe(3);
    expect(scorePrediction('6-10', 11)).toBe(3);
    expect(scorePrediction('11+', 11)).toBe(10);
    expect(scorePrediction('11+', 10)).toBe(3);
    expect(scorePrediction('11+', 4)).toBe(0);
  });

  it('POST /api/matches/:id/predictions enforces auth, window locking, duplicates, and validation', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool, jwtSecret: TEST_SECRET });

    // 401 without auth
    const noAuth = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(noAuth.status).toBe(401);

    const fan = await request(app)
      .post('/api/auth/signup')
      .send({ email: 'p1@example.com', password: 'password123', name: 'P1' });
    const token = fan.body.token as string;

    // Invalid bucket -> 400
    const badBucket = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 0, bucket: '99+' });
    expect(badBucket.status).toBe(400);

    // Over 0 starts -> window for over 1 opens
    await insertBall(pool, 'demo', {
      innings: 1,
      over_num: 0,
      ball_in_over: 1,
      batter: 'Rohit',
      non_striker: 'Gill',
      bowler: 'Starc',
      runs_bat: 1,
      runs_extras: 0,
      extra_type: null,
      is_wicket: false,
      wicket_kind: null,
      dismissed_batter: null,
      commentary: null,
    });

    // Over 0 is locked -> 409
    const locked = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(locked.status).toBe(409);

    // Over 1 succeeds -> 201, duplicate -> 409
    const created = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(created.status).toBe(201);
    expect(created.body.prediction.bucket).toBe('6-10');

    const dup = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dup.status).toBe(409);
  });

  it('GET /api/matches/:id/leaderboard scores overs idempotently and breaks ties deterministically', async () => {
    const pool = createInMemoryPool();
    const broadcastEvents: string[] = [];
    const predService = createPredictionsService(pool, {
      broadcast: async (_m, msg) => {
        broadcastEvents.push(msg.type);
      },
    });
    const app = createApp({ pool, jwtSecret: TEST_SECRET });

    const u1 = await request(app)
      .post('/api/auth/signup')
      .send({ email: 'u1@example.com', password: 'password123', name: 'Alice' });
    const u2 = await request(app)
      .post('/api/auth/signup')
      .send({ email: 'u2@example.com', password: 'password123', name: 'Bob' });

    // Start over 0 so over 1 is open
    await insertBall(pool, 'demo', {
      innings: 1, over_num: 0, ball_in_over: 1, batter: 'Rohit', non_striker: 'Gill', bowler: 'Starc',
      runs_bat: 0, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });

    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${u1.body.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${u2.body.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });

    // Bowl 6 legal balls of over 1 totaling 8 runs (bucket 6-10)
    let lastBall;
    for (let i = 1; i <= 6; i++) {
      lastBall = await insertBall(pool, 'demo', {
        innings: 1, over_num: 1, ball_in_over: i, batter: 'Rohit', non_striker: 'Gill', bowler: 'Starc',
        runs_bat: i <= 2 ? 4 : 0, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
      });
    }

    await predService.processBallForScoring(lastBall!);
    // Second settlement call is idempotent (0 rows updated)
    const secondSettle = await settleOverPredictions(pool, {
      matchId: 'demo',
      innings: 1,
      over: 1,
      actualRuns: 8,
    });
    expect(secondSettle).toBe(0);
    expect(broadcastEvents).toEqual(['prediction_scored', 'leaderboard']);

    const lbRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard).toEqual([
      { userId: 1, name: 'Alice', points: 10, rank: 1 },
      { userId: 2, name: 'Bob', points: 10, rank: 2 },
    ]);
  });
});
