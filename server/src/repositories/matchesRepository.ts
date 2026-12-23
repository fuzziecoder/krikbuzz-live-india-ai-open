import type { Pool, PoolClient } from 'pg';
import type { Match } from '../shared/types';

export type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

export async function listMatches(db: Queryable): Promise<Match[]> {
  const res = await db.query<Match>(
    `SELECT id, title, team_a, team_b, status, overs_limit, created_at
     FROM matches
     ORDER BY created_at ASC`,
  );
  return res.rows;
}

export async function findMatchById(db: Queryable, matchId: string): Promise<Match | null> {
  const res = await db.query<Match>(
    `SELECT id, title, team_a, team_b, status, overs_limit, created_at
     FROM matches
     WHERE id = $1`,
    [matchId],
  );
  return res.rows[0] ?? null;
}
