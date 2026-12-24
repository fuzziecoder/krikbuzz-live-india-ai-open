import type { Queryable } from './matchesRepository';

export interface ChatMessageRow {
  id: number;
  match_id: string;
  user_id: number;
  message: string;
  created_at: string;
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
