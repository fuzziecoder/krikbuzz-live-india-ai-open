import type { Pool, PoolClient } from 'pg';
import {
  createInitialSimulatorState,
  deriveSimulatorState,
  generateNextBall,
  type SimulatorState,
} from '../domain/simulator';
import { logger } from '../logger';
import { getCurrentInningsBalls, getMaxCycle, insertBall } from '../repositories/ballsRepository';
import { findMatchById } from '../repositories/matchesRepository';
import type { Ball } from '../shared/types';

const MAX_PENDING_STEPS = 2;
const DEFAULT_RECONNECT_BASE_MS = 1000;
const MAX_RECONNECT_MS = 30_000;

export interface BallSimulatorOptions {
  pool: Pool;
  matchId: string;
  intervalMs: number;
  rng?: () => number;
  now?: () => number;
  insertBallFn?: typeof insertBall;
  onBall?: (ball: Ball) => void | Promise<void>;
  reconnectBaseDelayMs?: number;
  retryWhenLocked?: boolean;
}

export class BallSimulator {
  private readonly pool: Pool;
  private readonly matchId: string;
  private readonly intervalMs: number;
  private readonly rng: () => number;
  private readonly now: () => number;
  private readonly insertBallFn: typeof insertBall;
  private readonly onBall?: (ball: Ball) => void | Promise<void>;
  private readonly reconnectBaseDelayMs: number;
  private readonly retryWhenLocked: boolean;

  private state: SimulatorState | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private nextAt = 0;
  private lockClient: PoolClient | null = null;
  private stepQueue: Promise<Ball | null> = Promise.resolve(null);
  private pendingSteps = 0;
  private oversLimit = 20;

  constructor(options: BallSimulatorOptions) {
    this.pool = options.pool;
    this.matchId = options.matchId;
    this.intervalMs = options.intervalMs;
    this.rng = options.rng ?? Math.random;
    this.now = options.now ?? Date.now;
    this.insertBallFn = options.insertBallFn ?? insertBall;
    this.onBall = options.onBall;
    this.reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? DEFAULT_RECONNECT_BASE_MS;
    this.retryWhenLocked = options.retryWhenLocked ?? false;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public hasAdvisoryLock(): boolean {
    return this.lockClient !== null;
  }

  /**
   * Acquires a session-level Postgres advisory lock on one dedicated PoolClient
   * for the lifetime of the lock, then resumes from the last stored ball.
   */
  public async start(): Promise<boolean> {
    if (this.running) {
      return true;
    }

    const match = await findMatchById(this.pool, this.matchId);
    if (!match) {
      return false;
    }
    this.oversLimit = match.overs_limit;

    const acquired = await this.acquireLockClient();
    if (!acquired) {
      if (this.retryWhenLocked) {
        this.running = true;
        this.scheduleReconnect(Math.max(this.reconnectBaseDelayMs, 5000));
      }
      return false;
    }

    await this.initState(this.oversLimit);

    this.running = true;
    this.nextAt = this.now() + this.intervalMs;
    this.scheduleNextTick();

    return true;
  }

  private async acquireLockClient(): Promise<boolean> {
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

      if (typeof (lockClient as unknown as { on?: unknown }).on === 'function') {
        lockClient.on('error', (err) => {
          this.handleLockConnectionLost(err);
        });
      }

      this.lockClient = lockClient;
      return true;
    } catch (err) {
      lockClient.release();
      throw err;
    }
  }

  private handleLockConnectionLost(err: Error): void {
    if (!this.running || !this.lockClient) {
      return;
    }

    logger.warn({ err, matchId: this.matchId }, 'Simulator lock client dropped; re-acquiring');

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const deadClient = this.lockClient;
    this.lockClient = null;
    this.state = null; // Force resume from last stored ball once re-acquired
    try {
      deadClient.release(true);
    } catch {
      // Ignore release errors on broken client
    }

    this.scheduleReconnect(this.reconnectBaseDelayMs);
  }

  private scheduleReconnect(delayMs: number): void {
    if (!this.running || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.reacquireAndResume(delayMs);
    }, delayMs);
  }

  private async reacquireAndResume(currentDelayMs: number): Promise<void> {
    if (!this.running) return;
    try {
      const acquired = await this.acquireLockClient();
      if (!acquired) {
        const nextDelay = Math.min(MAX_RECONNECT_MS, currentDelayMs * 2);
        this.scheduleReconnect(nextDelay);
        return;
      }
      await this.initState(this.oversLimit);
      this.nextAt = this.now() + this.intervalMs;
      this.scheduleNextTick();
      logger.info({ matchId: this.matchId }, 'Simulator re-acquired advisory lock and resumed');
    } catch (err) {
      logger.warn({ err, matchId: this.matchId }, 'Simulator lock re-acquire failed; retrying');
      const nextDelay = Math.min(MAX_RECONNECT_MS, currentDelayMs * 2);
      this.scheduleReconnect(nextDelay);
    }
  }

  /**
   * Drift-free scheduler: computes delay from a fixed target timestamp (`nextAt`).
   * If a tick is late (`nextAt <= now`), `delay` is 0 so the next tick fires immediately.
   */
  private scheduleNextTick(): void {
    if (!this.running) return;
    const delay = Math.max(0, this.nextAt - this.now());
    this.timer = setTimeout(() => {
      this.onTick();
    }, delay);
  }

  private onTick(): void {
    if (!this.running) return;
    this.nextAt += this.intervalMs;
    // Queue the step without delaying the next scheduled tick.
    void this.step().catch((err) => {
      logger.error({ err, matchId: this.matchId }, 'Simulator step failed');
    });
    this.scheduleNextTick();
  }

  private async initState(oversLimit: number): Promise<void> {
    if (this.state) return;
    const [{ balls: existingBalls }, maxCycle] = await Promise.all([
      getCurrentInningsBalls(this.pool, this.matchId),
      getMaxCycle(this.pool, this.matchId),
    ]);
    this.state =
      existingBalls.length > 0
        ? deriveSimulatorState(existingBalls, oversLimit, maxCycle)
        : createInitialSimulatorState(1, oversLimit, 1);
  }

  /**
   * Generates, persists, and emits one ball.
   * Serialized via a promise chain and capped at MAX_PENDING_STEPS to bound memory under DB stalls.
   */
  public step(): Promise<Ball | null> {
    if (this.pendingSteps >= MAX_PENDING_STEPS) {
      logger.warn(
        { matchId: this.matchId, pendingSteps: this.pendingSteps },
        'Dropping simulator tick: pending queue full',
      );
      return Promise.resolve(null);
    }

    this.pendingSteps += 1;
    const next = this.stepQueue
      .then(() => this.runStep())
      .finally(() => {
        this.pendingSteps -= 1;
      });
    // Keep the chain alive if a step rejects so subsequent ticks continue.
    this.stepQueue = next.catch(() => null);
    return next;
  }

  private async runStep(): Promise<Ball | null> {
    if (!this.state) {
      const match = await findMatchById(this.pool, this.matchId);
      if (!match) return null;
      await this.initState(match.overs_limit);
    }

    const { ball, nextState } = generateNextBall(this.state!, this.rng);
    let inserted: Ball;
    try {
      inserted = await this.insertBallFn(this.pool, this.matchId, ball);
    } catch (err) {
      logger.error({ err, matchId: this.matchId }, 'Simulator insert failed; state preserved');
      throw err;
    }

    // Advance state only after persistence succeeds.
    this.state = nextState;

    if (this.onBall) {
      await this.onBall(inserted);
    }
    return inserted;
  }

  public async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.stepQueue;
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
