import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { computeScoreboard } from '../domain/scoreboard';
import {
  TEAM_A_SQUAD,
  createInitialSimulatorState,
  createSeededRng,
  generateNextBall,
} from '../domain/simulator';
import { insertBall } from '../repositories/ballsRepository';
import type { Ball } from '../shared/types';
import { createInMemoryPool } from '../test/inMemoryPg';
import { BallSimulator } from './ballSimulator';

const TEST_SECRET = 'test-jwt-secret';

describe('BallSimulator & simulator domain', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts legal balls and overs accurately, ignoring wides and no-balls in legal count', () => {
    let state = createInitialSimulatorState(1, 20);
    // Sequence of rng values: wide (0.91), noball (0.94), then 6 dots (0.1)
    const rolls = [0.91, 0.94, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1];
    let idx = 0;
    const rng = () => rolls[idx++] ?? 0.1;

    const generated: Ball[] = [];
    for (let i = 0; i < rolls.length; i++) {
      const res = generateNextBall(state, rng);
      generated.push({ ...res.ball, match_id: 'demo', seq: i + 1 });
      state = res.nextState;
    }

    const board = computeScoreboard(generated);
    expect(board.legalBalls).toBe(6);
    expect(board.overs).toBe('1.0');
    expect(board.runs).toBe(2); // 1 wide + 1 noball
    expect(state.legalBalls).toBe(6);
  });

  it('ends innings at 10 wickets and transitions to innings 2, then loops back to innings 1', () => {
    let state = createInitialSimulatorState(1, 20);
    // Force 10 wickets (roll 0.97 >= 0.95 -> wicket, then 0.0 -> caught)
    const alwaysWicket = () => 0.97;

    for (let i = 0; i < 10; i++) {
      const res = generateNextBall(state, alwaysWicket);
      expect(res.ball.innings).toBe(1);
      expect(res.ball.is_wicket).toBe(true);
      state = res.nextState;
    }

    expect(state.wickets).toBe(10);
    // Next ball starts innings 2
    const innings2First = generateNextBall(state, () => 0.1);
    expect(innings2First.ball.innings).toBe(2);
    expect(innings2First.ball.over_num).toBe(0);
    expect(innings2First.ball.ball_in_over).toBe(1);

    // Force 10 wickets in innings 2 -> loops back to innings 1
    state = innings2First.nextState;
    for (let i = 0; i < 10; i++) {
      const res = generateNextBall(state, alwaysWicket);
      state = res.nextState;
    }
    const loopedInnings1 = generateNextBall(state, () => 0.1);
    expect(loopedInnings1.ball.innings).toBe(1);
  });

  it('ends innings at 20 overs (120 legal balls) and transitions to innings 2', () => {
    let state = createInitialSimulatorState(1, 20);
    const alwaysDot = () => 0.1;

    for (let i = 0; i < 120; i++) {
      const res = generateNextBall(state, alwaysDot);
      expect(res.ball.innings).toBe(1);
      state = res.nextState;
    }

    expect(state.legalBalls).toBe(120);
    const nextInnings = generateNextBall(state, alwaysDot);
    expect(nextInnings.ball.innings).toBe(2);
    expect(nextInnings.ball.over_num).toBe(0);
  });

  it('resumes from the last stored ball on boot and enforces single-instance advisory lock', async () => {
    const pool = createInMemoryPool();
    const emitted: Ball[] = [];

    const sim1 = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 60_000,
      rng: createSeededRng(42),
      onBall: (b) => {
        emitted.push(b);
      },
    });

    expect(await sim1.start()).toBe(true);

    // Second instance cannot acquire advisory lock while sim1 holds it
    const simBlocked = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 60_000,
      rng: createSeededRng(42),
    });
    expect(await simBlocked.start()).toBe(false);

    // Step 4 balls and stop sim1
    for (let i = 0; i < 4; i++) {
      await sim1.step();
    }
    expect(emitted.map((b) => b.seq)).toEqual([1, 2, 3, 4]);
    await sim1.stop();

    // New simulator instance resumes from seq 4 -> next ball is seq 5
    const sim2 = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 60_000,
      rng: createSeededRng(99),
    });
    expect(await sim2.start()).toBe(true);
    const ball5 = await sim2.step();
    expect(ball5?.seq).toBe(5);
    await sim2.stop();
  });

  it('POST /api/matches/:id/simulate enforces 401/403 and is idempotent for admin', async () => {
    const pool = createInMemoryPool();
    const simulators = new Map<string, BallSimulator>();
    const app = createApp({ pool, jwtSecret: TEST_SECRET, ballIntervalMs: 60_000, simulators });

    const noAuth = await request(app).post('/api/matches/demo/simulate');
    expect(noAuth.status).toBe(401);

    const fanSignup = await request(app).post('/api/auth/signup').send({
      email: 'fan@example.com',
      password: 'password123',
      name: 'Fan',
    });
    const fanAttempt = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanSignup.body.token}`);
    expect(fanAttempt.status).toBe(403);

    const adminHash = await bcrypt.hash('adminpass', 4);
    await pool.query(
      'INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, $3, $4)',
      ['admin@krikbuzz.local', adminHash, 'Admin', 'admin'],
    );
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@krikbuzz.local',
      password: 'adminpass',
    });
    const adminToken = adminLogin.body.token;

    const first = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ status: 'running', matchId: 'demo' });

    const second = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ status: 'running', matchId: 'demo' });
    expect(simulators.size).toBe(1);

    await simulators.get('demo')?.stop();
  });

  it('schedules ticks drift-free using nextAt += intervalMs and fires immediately when late', async () => {
    vi.useFakeTimers();
    const pool = createInMemoryPool();
    const tickTimes: number[] = [];
    let fakeNow = 0;

    const sim = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 2500,
      rng: createSeededRng(7),
      now: () => fakeNow,
      onBall: async () => {
        tickTimes.push(fakeNow);
        // Simulate slow async broadcast/DB work (500ms); must NOT drift nextAt
        await new Promise((r) => setTimeout(r, 500));
      },
    });

    await sim.start();

    fakeNow = 2500;
    await vi.advanceTimersByTimeAsync(2500);
    expect(tickTimes).toEqual([2500]);

    // Even though onBall took 500ms, the 2nd tick still fires at t=5000 (not 5500)
    fakeNow = 5000;
    await vi.advanceTimersByTimeAsync(2500);
    expect(tickTimes).toEqual([2500, 5000]);

    // Simulate a late tick: clock jumped to 10500 (past 7500 & 10000); next ticks fire immediately
    fakeNow = 10500;
    await vi.advanceTimersByTimeAsync(2500);
    expect(tickTimes.length).toBeGreaterThanOrEqual(3);

    const stopPromise = sim.stop();
    await vi.advanceTimersByTimeAsync(5000);
    await stopPromise;
  });

  it('serializes step() calls when insert takes longer than the interval without duplicating ball_in_over', async () => {
    const pool = createInMemoryPool();
    const inserted: Ball[] = [];
    let inFlight = 0;
    let maxInFlight = 0;

    const sim = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 10,
      rng: () => 0.1, // always legal dot ball -> clean ball_in_over 1..6
      insertBallFn: async (p, matchId, data) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        // Slow insert: 35ms > 10ms interval
        await new Promise((r) => setTimeout(r, 35));
        const ball = await insertBall(p, matchId, data);
        inFlight -= 1;
        inserted.push(ball);
        return ball;
      },
    });

    await sim.start();
    // Let ticks fire while 35ms inserts are running (allow for Windows ~15ms timer granularity)
    await new Promise((r) => setTimeout(r, 120));
    await sim.stop();

    expect(maxInFlight).toBe(1);
    expect(inserted.length).toBeGreaterThanOrEqual(3);

    // Strictly ordered seqs (1, 2, 3...) and strictly ordered ball_in_over (1, 2, 3...) with no duplicates
    const seqs = inserted.map((b) => b.seq);
    const expectedSeqs = Array.from({ length: inserted.length }, (_, i) => i + 1);
    expect(seqs).toEqual(expectedSeqs);

    const ballPositions = inserted.map((b) => `${b.innings}:${b.over_num}.${b.ball_in_over}`);
    expect(new Set(ballPositions).size).toBe(ballPositions.length);
    for (let i = 0; i < Math.min(6, inserted.length); i++) {
      expect(inserted[i].over_num).toBe(0);
      expect(inserted[i].ball_in_over).toBe(i + 1);
    }
  });

  it('preserves state when insert fails and caps pending ticks at 2', async () => {
    const pool = createInMemoryPool();
    let shouldFail = true;
    let releaseFirstInsert!: () => void;
    const firstInsertGate = new Promise<void>((resolve) => {
      releaseFirstInsert = resolve;
    });
    let insertCalls = 0;

    const sim = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 60_000,
      rng: () => 0.1, // always legal dot ball
      insertBallFn: async (p, matchId, data) => {
        insertCalls += 1;
        if (insertCalls === 1 && shouldFail) {
          throw new Error('transient db failure');
        }
        if (insertCalls === 2) {
          await firstInsertGate;
        }
        return insertBall(p, matchId, data);
      },
    });

    // 1) Failed insert must not advance state: next successful insert still gets over 0, ball 1
    await expect(sim.step()).rejects.toThrow('transient db failure');
    shouldFail = false;

    // 2) Fire 4 concurrent step() calls while call #2 is blocked on firstInsertGate.
    // Cap is 2 (1 active + 1 queued); calls #4 and #5 must be dropped and return null.
    const p1 = sim.step();
    const p2 = sim.step();
    const p3 = sim.step();
    const p4 = sim.step();

    // Give microtasks a tick to enter insertBallFn for p1
    await new Promise((r) => setTimeout(r, 10));
    releaseFirstInsert();

    const [b1, b2, b3, b4] = await Promise.all([p1, p2, p3, p4]);
    expect(b1).not.toBeNull();
    expect(b1?.over_num).toBe(0);
    expect(b1?.ball_in_over).toBe(1); // state was preserved after the failed insert
    expect(b2).not.toBeNull();
    expect(b2?.ball_in_over).toBe(2);
    expect(b3).toBeNull();
    expect(b4).toBeNull();
  });

  it('simulates a full innings: ends at 10 wickets or 20 overs, picks unused squad batters in order, and never reuses a dismissed batter', async () => {
    const pool = createInMemoryPool();
    const sim = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 60_000,
      rng: createSeededRng(2026),
    });

    const innings1Balls: Ball[] = [];
    // Step until innings 2 begins (max 300 deliveries safety bound)
    for (let i = 0; i < 300; i++) {
      const ball = await sim.step();
      if (!ball) break;
      if (ball.innings === 2) break;
      innings1Balls.push(ball);
    }

    const board = computeScoreboard(innings1Balls);
    expect(board.wickets === 10 || board.legalBalls === 120).toBe(true);
    expect(board.wickets).toBeLessThanOrEqual(10);
    expect(board.legalBalls).toBeLessThanOrEqual(120);

    const dismissed = new Set<string>();
    const seenOrder: string[] = [];

    for (const ball of innings1Balls) {
      // No previously dismissed batter may appear as striker or non-striker
      expect(dismissed.has(ball.batter)).toBe(false);
      expect(dismissed.has(ball.non_striker)).toBe(false);

      if (!seenOrder.includes(ball.batter)) seenOrder.push(ball.batter);
      if (!seenOrder.includes(ball.non_striker)) seenOrder.push(ball.non_striker);

      if (ball.is_wicket && ball.dismissed_batter) {
        expect(dismissed.has(ball.dismissed_batter)).toBe(false);
        dismissed.add(ball.dismissed_batter);
      }
    }

    // Batters must appear in exact TEAM_A_SQUAD order (first two may swap strike before first appearance)
    const expectedPrefix = TEAM_A_SQUAD.slice(0, seenOrder.length);
    expect(new Set(seenOrder)).toEqual(new Set(expectedPrefix));
    expect(seenOrder.slice(2)).toEqual(expectedPrefix.slice(2));
  });

  it('resumes from 119 legal balls, closes innings at 120th legal ball, and starts innings 2 on next ball', async () => {
    const pool = createInMemoryPool();
    const { insertBall } = await import('../repositories/ballsRepository');

    // Seed 119 legal balls in cycle 1, innings 1
    for (let i = 0; i < 119; i++) {
      await insertBall(pool, 'demo', {
        cycle: 1,
        innings: 1,
        over_num: Math.floor(i / 6),
        ball_in_over: (i % 6) + 1,
        batter: 'Rohit Sharma',
        non_striker: 'Shubman Gill',
        bowler: 'Mitchell Starc',
        runs_bat: 0,
        runs_extras: 0,
        extra_type: null,
        is_wicket: false,
        wicket_kind: null,
        dismissed_batter: null,
        commentary: null,
      });
    }

    const sim = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 60_000,
      rng: () => 0.1, // always legal dot ball
    });

    // 120th legal ball completes innings 1 (over 19, ball 6 -> 20.0 overs)
    const ball120 = await sim.step();
    expect(ball120?.innings).toBe(1);
    expect(ball120?.over_num).toBe(19);
    expect(ball120?.ball_in_over).toBe(6);

    // Following ball must start innings 2 (never a 121st legal ball)
    const nextInningsBall = await sim.step();
    expect(nextInningsBall?.cycle).toBe(1);
    expect(nextInningsBall?.innings).toBe(2);
    expect(nextInningsBall?.over_num).toBe(0);
    expect(nextInningsBall?.ball_in_over).toBe(1);
  });

  it('never collides with higher cycles in DB when resuming from a completed lower cycle', async () => {
    const pool = createInMemoryPool();
    const { insertBall } = await import('../repositories/ballsRepository');

    // Existing cycle 18 in DB
    await insertBall(pool, 'demo', {
      cycle: 18,
      innings: 1,
      over_num: 0,
      ball_in_over: 1,
      batter: 'Rohit Sharma',
      non_striker: 'Shubman Gill',
      bowler: 'Mitchell Starc',
      runs_bat: 1,
      runs_extras: 0,
      extra_type: null,
      is_wicket: false,
      wicket_kind: null,
      dismissed_batter: null,
      commentary: null,
    });

    // Latest seqs erroneously tagged cycle 4, innings 2 with 120 legal balls
    for (let i = 0; i < 120; i++) {
      await insertBall(pool, 'demo', {
        cycle: 4,
        innings: 2,
        over_num: Math.floor(i / 6),
        ball_in_over: (i % 6) + 1,
        batter: 'Travis Head',
        non_striker: 'Mitchell Marsh',
        bowler: 'Jasprit Bumrah',
        runs_bat: 0,
        runs_extras: 0,
        extra_type: null,
        is_wicket: false,
        wicket_kind: null,
        dismissed_batter: null,
        commentary: null,
      });
    }

    const sim = new BallSimulator({
      pool,
      matchId: 'demo',
      intervalMs: 60_000,
      rng: () => 0.1,
    });

    const nextBall = await sim.step();
    expect(nextBall?.cycle).toBe(19);
    expect(nextBall?.innings).toBe(1);
    expect(nextBall?.over_num).toBe(0);
    expect(nextBall?.ball_in_over).toBe(1);
  });

  it('re-acquires advisory lock with backoff and resumes when lock client connection drops', async () => {
    const { EventEmitter } = await import('node:events');
    const basePool = createInMemoryPool();
    const lockClients: Array<InstanceType<typeof EventEmitter> & { query: any; release: any }> = [];

    const wrappedPool = {
      query: (sql: string, params?: unknown[]) => basePool.query(sql, params),
      connect: async () => {
        const realClient = await basePool.connect();
        const emitterClient = Object.assign(new EventEmitter(), {
          query: realClient.query.bind(realClient),
          release: (destroy?: boolean) => {
            if (destroy) {
              // Simulate Postgres automatically releasing session advisory locks on disconnect
              void realClient.query('SELECT pg_advisory_unlock(hashtext($1))', ['sim:demo']);
            }
            realClient.release();
          },
        });
        lockClients.push(emitterClient);
        return emitterClient;
      },
    } as unknown as typeof basePool;

    const sim = new BallSimulator({
      pool: wrappedPool,
      matchId: 'demo',
      intervalMs: 60_000,
      reconnectBaseDelayMs: 20,
      rng: () => 0.1,
    });

    expect(await sim.start()).toBe(true);
    expect(sim.hasAdvisoryLock()).toBe(true);

    const b1 = await sim.step();
    expect(b1?.seq).toBe(1);

    // Simulate connection drop on the lock client
    const firstLockClient = lockClients[0];
    firstLockClient.emit('error', new Error('connection terminated unexpectedly'));
    expect(sim.hasAdvisoryLock()).toBe(false);

    // Wait for backoff retry to re-acquire lock
    await new Promise((r) => setTimeout(r, 80));
    expect(sim.hasAdvisoryLock()).toBe(true);
    expect(lockClients.length).toBeGreaterThanOrEqual(2);

    // Resumes from last stored ball (seq 1 -> seq 2)
    const b2 = await sim.step();
    expect(b2?.seq).toBe(2);
    expect(b2?.ball_in_over).toBe(2);

    await sim.stop();
  });
});
