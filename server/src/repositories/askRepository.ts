import type { CommentarySource } from '../shared/types';
import type { Queryable } from './matchesRepository';

export interface AskHistoryRow {
  id: number;
  match_id: string;
  user_id: number | null;
  session_id: string;
  question: string;
  answer: string;
  source: CommentarySource;
  created_at: string;
}

export async function insertAskHistory(
  db: Queryable,
  data: {
    matchId: string;
    userId: number | null;
    sessionId: string;
    question: string;
    answer: string;
    source: CommentarySource;
  },
): Promise<AskHistoryRow> {
  const res = await db.query<AskHistoryRow>(
    `INSERT INTO ask_history (match_id, user_id, session_id, question, answer, source)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, match_id, user_id, session_id, question, answer, source, created_at`,
    [data.matchId, data.userId, data.sessionId, data.question, data.answer, data.source],
  );
  return res.rows[0];
}

export async function getAskHistory(
  db: Queryable,
  params: { matchId: string; userId: number | null; sessionId: string; limit: number },
): Promise<AskHistoryRow[]> {
  const res =
    params.userId !== null
      ? await db.query<AskHistoryRow>(
          `SELECT id, match_id, user_id, session_id, question, answer, source, created_at
           FROM (
             SELECT id, match_id, user_id, session_id, question, answer, source, created_at
             FROM ask_history
             WHERE match_id = $1 AND (user_id = $2 OR session_id = $3)
             ORDER BY created_at DESC, id DESC
             LIMIT $4
           ) sub
           ORDER BY created_at ASC, id ASC`,
          [params.matchId, params.userId, params.sessionId, params.limit],
        )
      : await db.query<AskHistoryRow>(
          `SELECT id, match_id, user_id, session_id, question, answer, source, created_at
           FROM (
             SELECT id, match_id, user_id, session_id, question, answer, source, created_at
             FROM ask_history
             WHERE match_id = $1 AND session_id = $2
             ORDER BY created_at DESC, id DESC
             LIMIT $3
           ) sub
           ORDER BY created_at ASC, id ASC`,
          [params.matchId, params.sessionId, params.limit],
        );

  return res.rows;
}
