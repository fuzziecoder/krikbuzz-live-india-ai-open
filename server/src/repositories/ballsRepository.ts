import type { Pool } from 'pg';
import { AppError } from '../errors';
import type { Ball } from '../shared/types';
import type { Queryable } from './matchesRepository';

export type NewBallInput = Omit<Ball, 'id' | 'seq' | 'match_id' | 'created_at'>;

const BALL_COLUMNS = `
  id, match_id, seq, cycle, innings, over_num, ball_in_over,
  batter, non_striker, bowler, runs_bat, runs_extras, extra_type,
  is_wicket, wicket_kind, dismissed_batter, commentary, commentary_source, created_at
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

export async function getCurrentInningsBalls(
  db: Queryable,
  matchId: string,
): Promise<{ cycle: number; innings: 1 | 2; balls: Ball[]; innings1Balls: Ball[] }> {
  const latestRes = await db.query<{ cycle: number; innings: 1 | 2 }>(
    `SELECT cycle, innings FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1`,
    [matchId],
  );
  if (latestRes.rowCount === 0) {
    return { cycle: 1, innings: 1, balls: [], innings1Balls: [] };
  }

  const { cycle, innings } = latestRes.rows[0];
  const currentRes = await db.query<Ball>(
    `SELECT ${BALL_COLUMNS}
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3
     ORDER BY seq ASC`,
    [matchId, cycle, innings],
  );

  let innings1Balls: Ball[] = [];
  if (innings === 2) {
    const inn1Res = await db.query<Ball>(
      `SELECT ${BALL_COLUMNS}
       FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = 1
       ORDER BY seq ASC`,
      [matchId, cycle],
    );
    innings1Balls = inn1Res.rows;
  }

  return { cycle, innings, balls: currentRes.rows, innings1Balls };
}

export async function getMaxCycle(db: Queryable, matchId: string): Promise<number> {
  const res = await db.query<{ max_cycle: number }>(
    `SELECT COALESCE(MAX(cycle), 0)::int AS max_cycle FROM balls WHERE match_id = $1`,
    [matchId],
  );
  return Number(res.rows[0]?.max_cycle ?? 0);
}

export async function updateBallCommentary(
  db: Queryable,
  matchId: string,
  seq: number,
  commentary: string,
  source: 'llm' | 'template' = 'template',
): Promise<void> {
  await db.query(
    `UPDATE balls SET commentary = $1, commentary_source = $2 WHERE match_id = $3 AND seq = $4`,
    [commentary, source, matchId, seq],
  );
}
