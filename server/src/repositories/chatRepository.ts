import type { Queryable } from './matchesRepository';

export interface ChatMessageRow {
  id: number;
  match_id: string;
  user_id: number;
  message: string;
  created_at: string;
}

export interface ChatMessageWithUser {
  id: number;
  matchId: string;
  userId: number;
  userName: string;
  text: string;
  createdAt: string;
}

export async function insertChatMessage(
  db: Queryable,
  data: { matchId: string; userId: number; message: string },
): Promise<ChatMessageRow> {
  const res = await db.query<ChatMessageRow>(
    `INSERT INTO chat_messages (match_id, user_id, message)
     VALUES ($1, $2, $3)
     RETURNING id, match_id, user_id, message, created_at`,
    [data.matchId, data.userId, data.message],
  );
  return res.rows[0];
}

export async function getRecentChatMessages(
  db: Queryable,
  matchId: string,
  limit = 50,
): Promise<ChatMessageWithUser[]> {
  const res = await db.query<{
    id: number;
    match_id: string;
    user_id: number;
    user_name: string;
    message: string;
    created_at: string;
  }>(
    `SELECT id, match_id, user_id, user_name, message, created_at
     FROM (
       SELECT c.id, c.match_id, c.user_id, COALESCE(NULLIF(u.name, ''), u.email) AS user_name, c.message, c.created_at
       FROM chat_messages c
       JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT $2
     ) sub
     ORDER BY created_at ASC, id ASC`,
    [matchId, limit],
  );

  return res.rows.map((r) => ({
    id: Number(r.id),
    matchId: r.match_id,
    userId: Number(r.user_id),
    userName: r.user_name,
    text: r.message,
    createdAt: r.created_at,
  }));
}
