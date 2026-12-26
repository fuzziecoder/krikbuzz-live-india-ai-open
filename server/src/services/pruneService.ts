import type { Pool } from 'pg';
import { logger } from '../logger';

const BATCH_SIZE = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PruneResult {
  deletedBalls: number;
  deletedChats: number;
  deletedAskHistory: number;
}

/**
 * Deletes balls older than 24h (always preserving the latest 3 cycles per match),
 * chat_messages older than 7 days, and ask_history older than 7 days,
 * in batches of 5000 without resetting seq.
 */
export async function pruneOldData(
  pool: Pool,
  batchSize = BATCH_SIZE,
): Promise<PruneResult> {
  let deletedBalls = 0;
  let deletedChats = 0;
  let deletedAskHistory = 0;

  while (true) {
    const res = await pool.query(
      `WITH target AS (
         SELECT b.id
         FROM balls b
         WHERE b.created_at < NOW() - INTERVAL '24 hours'
           AND b.cycle NOT IN (
             SELECT DISTINCT b2.cycle
             FROM balls b2
             WHERE b2.match_id = b.match_id
             ORDER BY b2.cycle DESC
             LIMIT 3
           )
         LIMIT $1
       )
       DELETE FROM balls
       WHERE id IN (SELECT id FROM target)`,
      [batchSize],
    );
    const count = res.rowCount ?? 0;
    deletedBalls += count;
    if (count < batchSize) break;
  }

  while (true) {
    const res = await pool.query(
      `WITH target AS (
         SELECT id
         FROM chat_messages
         WHERE created_at < NOW() - INTERVAL '7 days'
         LIMIT $1
       )
       DELETE FROM chat_messages
       WHERE id IN (SELECT id FROM target)`,
      [batchSize],
    );
    const count = res.rowCount ?? 0;
    deletedChats += count;
    if (count < batchSize) break;
  }

  while (true) {
    const res = await pool.query(
      `WITH target AS (
         SELECT id
         FROM ask_history
         WHERE created_at < NOW() - INTERVAL '7 days'
         LIMIT $1
       )
       DELETE FROM ask_history
       WHERE id IN (SELECT id FROM target)`,
      [batchSize],
    );
    const count = res.rowCount ?? 0;
    deletedAskHistory += count;
    if (count < batchSize) break;
  }

  return { deletedBalls, deletedChats, deletedAskHistory };
}

export function startDailyPruneJob(
  pool: Pool,
  hasAdvisoryLock: () => boolean,
  intervalMs = DAY_MS,
): { stop: () => void } {
  const timer = setInterval(() => {
    if (!hasAdvisoryLock()) return;
    void pruneOldData(pool)
      .then((res) => {
        if (res.deletedBalls > 0 || res.deletedChats > 0) {
          logger.info(res, 'Pruned old balls and chat messages');
        }
      })
      .catch((err) => {
        logger.error({ err }, 'Daily prune job failed');
      });
  }, intervalMs);

  timer.unref();
  return {
    stop: () => clearInterval(timer),
  };
}
