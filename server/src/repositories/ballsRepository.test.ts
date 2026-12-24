import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createInMemoryPool } from '../test/inMemoryPg';
import { insertBall, type NewBallInput } from './ballsRepository';

function makeBallInput(overrides: Partial<NewBallInput> = {}): NewBallInput {
  return {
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
    ...overrides,
  };
}

describe('ballsRepository & matches endpoints', () => {
  it('allocates unique, gapless seqs across 50 concurrent inserts', async () => {
    const pool = createInMemoryPool();

    const inserted = await Promise.all(
      Array.from({ length: 50 }, (_, idx) =>
        insertBall(pool, 'demo', makeBallInput({ ball_in_over: (idx % 6) + 1, runs_bat: idx % 7 })),
      ),
    );

    const seqs = inserted.map((b) => b.seq).sort((a, b) => a - b);
    expect(seqs).toHaveLength(50);
    expect(new Set(seqs).size).toBe(50);
    expect(seqs).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it('returns 404 when inserting a ball for an unknown match', async () => {
    const pool = createInMemoryPool();
    await expect(insertBall(pool, 'unknown', makeBallInput())).rejects.toMatchObject({
      statusCode: 404,
      code: 'MATCH_NOT_FOUND',
    });
  });

  it('GET /api/matches includes demo match', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool });

    const res = await request(app).get('/api/matches');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
    expect(res.body.matches.some((m: { id: string }) => m.id === 'demo')).toBe(true);
  });

  it('GET /api/matches/:id/balls filters by since and returns ascending balls', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool });

    await insertBall(pool, 'demo', makeBallInput({ runs_bat: 1 }));
    await insertBall(pool, 'demo', makeBallInput({ runs_bat: 4 }));
    await insertBall(pool, 'demo', makeBallInput({ runs_bat: 6 }));

    const allRes = await request(app).get('/api/matches/demo/balls');
    expect(allRes.status).toBe(200);
    expect(allRes.body.balls).toHaveLength(3);
    expect(allRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3]);

    const sinceRes = await request(app).get('/api/matches/demo/balls?since=1');
    expect(sinceRes.status).toBe(200);
    expect(sinceRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3]);
    expect(sinceRes.body.balls[0]).toMatchObject({
      match_id: 'demo',
      seq: 2,
      runs_bat: 4,
      batter: 'Rohit',
      bowler: 'Starc',
    });
  });

  it('GET /api/matches/:id/balls returns 404 for unknown match and 400 for invalid since', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool });

    const notFound = await request(app).get('/api/matches/nope/balls');
    expect(notFound.status).toBe(404);
    expect(notFound.body).toEqual({
      error: {
        code: 'MATCH_NOT_FOUND',
        message: "Match 'nope' not found",
      },
    });

    const badQuery = await request(app).get('/api/matches/demo/balls?since=-5');
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/matches/:id/scoreboard returns only the highest seq cycle and innings', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool });

    await insertBall(pool, 'demo', makeBallInput({ cycle: 1, innings: 1, runs_bat: 6 }));
    await insertBall(pool, 'demo', makeBallInput({ cycle: 2, innings: 1, runs_bat: 4 }));
    await insertBall(pool, 'demo', makeBallInput({ cycle: 3, innings: 1, batter: 'Kohli', runs_bat: 2 }));

    const res = await request(app).get('/api/matches/demo/scoreboard');
    expect(res.status).toBe(200);
    expect(res.body.scoreboard.cycle).toBe(3);
    expect(res.body.scoreboard.innings).toBe(1);
    expect(res.body.scoreboard.runs).toBe(2);
  });
});
