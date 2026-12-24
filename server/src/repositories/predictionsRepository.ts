import type { Pool } from 'pg';
import { scorePrediction } from '../domain/predictions';
import { AppError } from '../errors';
import type { LeaderboardEntry, Prediction, PredictionBucket } from '../shared/types';
import type { Queryable } from './matchesRepository';

export async function createPrediction(
  db: Queryable,
  data: {
    userId: number;
    matchId: string;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  },
): Promise<Prediction> {
  try {
    const res = await db.query<Prediction>(
      `INSERT INTO predictions (user_id, match_id, innings, over_num, predicted_runs, bucket)
       VALUES ($1, $2, $3, $4, 0, $5)
       RETURNING id, user_id, match_id, innings, over_num, bucket, points_awarded, scored_at, created_at`,
      [data.userId, data.matchId, data.innings, data.over, data.bucket],
    );
    return res.rows[0];
  } catch (err: unknown) {
    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '23505' || pgErr.message?.includes('unique constraint')) {
      throw new AppError(409, 'DUPLICATE_PREDICTION', 'Prediction already submitted for this over');
    }
    throw err;
  }
}

export async function settleOverPredictions(
  pool: Pool,
  params: { matchId: string; innings: 1 | 2; over: number; actualRuns: number },
): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pendingRes = await client.query<{ id: number; bucket: PredictionBucket }>(
      `SELECT id, bucket FROM predictions
       WHERE match_id = $1 AND innings = $2 AND over_num = $3 AND scored_at IS NULL
       FOR UPDATE`,
      [params.matchId, params.innings, params.over],
    );

    for (const row of pendingRes.rows) {
      const points = scorePrediction(row.bucket, params.actualRuns);
      await client.query(
        `UPDATE predictions
         SET points_awarded = $1, is_settled = TRUE, scored_at = NOW()
         WHERE id = $2`,
        [points, row.id],
      );
    }

    await client.query('COMMIT');
    return pendingRes.rowCount ?? pendingRes.rows.length;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function getLeaderboard(
  db: Queryable,
  matchId: string,
): Promise<LeaderboardEntry[]> {
  const res = await db.query<{ user_id: number; name: string; points: string | number }>(
    `SELECT p.user_id, u.name, COALESCE(SUM(p.points_awarded), 0) AS points
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY p.user_id, u.name
     ORDER BY points DESC, p.user_id ASC`,
    [matchId],
  );

  return res.rows.map((row, idx) => ({
    userId: Number(row.user_id),
    name: row.name,
    points: Number(row.points),
    rank: idx + 1,
  }));
}
