import type { Pool } from 'pg';
import { AppError } from '../errors';
import type { Ball } from '../shared/types';
import type { Queryable } from './matchesRepository';

export type NewBallInput = Omit<Ball, 'id' | 'seq' | 'match_id' | 'created_at'>;

const BALL_COLUMNS = `
  id, match_id, seq, cycle, innings, over_num, ball_in_over,
  batter, non_striker, bowler, runs_bat, runs_extras, extra_type,
  is_wicket, wicket_kind, dismissed_batter, commentary, created_at
`;

/**
 * Inserts a ball and allocates a strictly increasing, gapless `seq` per match
 * inside a single transaction by locking the match's counter row (`FOR UPDATE`).
 */
export async function insertBall(pool: Pool, matchId: string, data: NewBallInput): Promise<Ball> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const counterRes = await client.query<{ last_seq: number }>(
      `SELECT last_seq FROM match_seq_counters WHERE match_id = $1 FOR UPDATE`,
      [matchId],
    );

    if (counterRes.rowCount === 0) {
      throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
    }

    const nextSeq = Number(counterRes.rows[0].last_seq) + 1;

    await client.query(
      `UPDATE match_seq_counters SET last_seq = $1 WHERE match_id = $2`,
      [nextSeq, matchId],
    );

    const insertRes = await client.query<Ball>(
      `INSERT INTO balls (
        match_id, seq, cycle, innings, over_num, ball_in_over,
        batter, non_striker, bowler, runs_bat, runs_extras, extra_type,
        is_wicket, wicket_kind, dismissed_batter, commentary
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING ${BALL_COLUMNS}`,
      [
        matchId,
        nextSeq,
        data.cycle ?? 1,
        data.innings,
        data.over_num,
        data.ball_in_over,
        data.batter,
        data.non_striker,
        data.bowler,
        data.runs_bat,
        data.runs_extras,
        data.extra_type,
        data.is_wicket,
        data.wicket_kind,
        data.dismissed_batter,
        data.commentary ?? null,
      ],
    );

    await client.query('COMMIT');
    return insertRes.rows[0];
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function getBallsSince(
  db: Queryable,
  matchId: string,
  since = 0,
): Promise<Ball[]> {
  const res = await db.query<Ball>(
    `SELECT ${BALL_COLUMNS}
     FROM balls
     WHERE match_id = $1 AND seq > $2
     ORDER BY seq ASC`,
    [matchId, since],
  );
  return res.rows;
}

export async function updateBallCommentary(
  db: Queryable,
  matchId: string,
  seq: number,
  commentary: string,
): Promise<void> {
  await db.query(
    `UPDATE balls SET commentary = $1 WHERE match_id = $2 AND seq = $3`,
    [commentary, matchId, seq],
  );
}
