import type { Pool, PoolClient } from 'pg';
import {
  createInitialSimulatorState,
  deriveSimulatorState,
  generateNextBall,
  type SimulatorState,
} from '../domain/simulator';
import { logger } from '../logger';
import { getBallsSince, insertBall } from '../repositories/ballsRepository';
import { findMatchById } from '../repositories/matchesRepository';
import type { Ball } from '../shared/types';

export interface BallSimulatorOptions {
  pool: Pool;
  matchId: string;
  intervalMs: number;
  rng?: () => number;
  onBall?: (ball: Ball) => void | Promise<void>;
}

export class BallSimulator {
  private readonly pool: Pool;
  private readonly matchId: string;
  private readonly intervalMs: number;
  private readonly rng: () => number;
  private readonly onBall?: (ball: Ball) => void | Promise<void>;

  private state: SimulatorState | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lockClient: PoolClient | null = null;
  private stepping = false;

  constructor(options: BallSimulatorOptions) {
    this.pool = options.pool;
    this.matchId = options.matchId;
    this.intervalMs = options.intervalMs;
    this.rng = options.rng ?? Math.random;
    this.onBall = options.onBall;
  }

  public isRunning(): boolean {
    return this.timer !== null;
  }

  /**
   * Acquires a session-level Postgres advisory lock so only one server instance
   * simulates a given match at a time, then resumes from the last stored ball.
   */
  public async start(): Promise<boolean> {
    if (this.timer !== null) {
      return true;
    }

    const match = await findMatchById(this.pool, this.matchId);
    if (!match) {
      return false;
    }

    const lockClient = await this.pool.connect();
    try {
      const lockRes = await lockClient.query<{ acquired: boolean }>(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
        [`sim:${this.matchId}`],
      );
      if (!lockRes.rows[0]?.acquired) {
        lockClient.release();
        logger.info({ matchId: this.matchId }, 'Simulator advisory lock held by another instance');
        return false;
      }
      this.lockClient = lockClient;
    } catch (err) {
      lockClient.release();
      throw err;
    }

    await this.initState(match.overs_limit);

    this.timer = setInterval(() => {
      void this.step().catch((err) => {
        logger.error({ err, matchId: this.matchId }, 'Simulator step failed');
      });
    }, this.intervalMs);

    return true;
  }

  private async initState(oversLimit: number): Promise<void> {
    if (this.state) return;
    const existingBalls = await getBallsSince(this.pool, this.matchId, 0);
    this.state =
      existingBalls.length > 0
        ? deriveSimulatorState(existingBalls, oversLimit)
        : createInitialSimulatorState(1, oversLimit);
  }

  /** Generates, persists, and emits one ball. */
  public async step(): Promise<Ball | null> {
    if (this.stepping) {
      return null;
    }
    this.stepping = true;
    try {
      if (!this.state) {
        const match = await findMatchById(this.pool, this.matchId);
        if (!match) return null;
        await this.initState(match.overs_limit);
      }

      const { ball, nextState } = generateNextBall(this.state!, this.rng);
      const inserted = await insertBall(this.pool, this.matchId, ball);
      this.state = nextState;

      if (this.onBall) {
        await this.onBall(inserted);
      }
      return inserted;
    } finally {
      this.stepping = false;
    }
  }

  public async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.lockClient) {
      try {
        await this.lockClient.query('SELECT pg_advisory_unlock(hashtext($1))', [
          `sim:${this.matchId}`,
        ]);
      } catch {
        // Ignore unlock errors on shutdown
      } finally {
        this.lockClient.release();
        this.lockClient = null;
      }
    }
  }
}
