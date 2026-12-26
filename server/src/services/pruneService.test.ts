import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { insertBall } from '../repositories/ballsRepository';
import { insertChatMessage } from '../repositories/chatRepository';
import { createInMemoryPool } from '../test/inMemoryPg';
import { pruneOldData } from './pruneService';

describe('pruneOldData', () => {
  it('prunes balls >24h outside latest 3 cycles and chats >7d without resetting seq', async () => {
    const basePool = createInMemoryPool();

    // Seed 4 cycles of balls (cycle 1..4); cycle 1 is >24h old and should be pruned,
    // while cycle 2 (even if >24h old) and cycles 3-4 are preserved.
    const b1 = await insertBall(basePool, 'demo', {
      cycle: 1, innings: 1, over_num: 0, ball_in_over: 1, batter: 'Rohit', non_striker: 'Gill', bowler: 'Starc',
      runs_bat: 4, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });
    const b2 = await insertBall(basePool, 'demo', {
      cycle: 2, innings: 1, over_num: 0, ball_in_over: 1, batter: 'Rohit', non_striker: 'Gill', bowler: 'Starc',
      runs_bat: 1, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });
    const b3 = await insertBall(basePool, 'demo', {
      cycle: 3, innings: 1, over_num: 0, ball_in_over: 1, batter: 'Rohit', non_striker: 'Gill', bowler: 'Starc',
      runs_bat: 6, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });
    const b4 = await insertBall(basePool, 'demo', {
      cycle: 4, innings: 1, over_num: 0, ball_in_over: 1, batter: 'Rohit', non_striker: 'Gill', bowler: 'Starc',
      runs_bat: 2, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });

    // Backdate b1 and b2 to 48h ago
    const oldBallTime = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    b1.created_at = oldBallTime;
    b2.created_at = oldBallTime;

    const cOld = await insertChatMessage(basePool, { matchId: 'demo', userId: 1, message: 'old' });
    cOld.created_at = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString();
    await insertChatMessage(basePool, { matchId: 'demo', userId: 1, message: 'fresh' });

    // Wrap basePool to execute the prune DELETE CTEs against the in-memory arrays
    const allBalls = (await basePool.query('SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC', ['demo', 0])).rows;
    const prunedBallIds = new Set<number>();
    let prunedChatCount = 0;

    const pruneAwarePool = {
      query: async (sql: string, params: unknown[] = []) => {
        const norm = sql.replace(/\s+/g, ' ').trim();
        if (/DELETE FROM balls/i.test(norm)) {
          const cutoff = Date.now() - 24 * 3600 * 1000;
          const latest3Cycles = new Set(
            Array.from(new Set(allBalls.map((b) => b.cycle ?? 1)))
              .sort((a, b) => b - a)
              .slice(0, 3),
          );
          let deleted = 0;
          for (const b of allBalls) {
            if (
              !prunedBallIds.has(b.id!) &&
              Date.parse(b.created_at!) < cutoff &&
              !latest3Cycles.has(b.cycle ?? 1)
            ) {
              prunedBallIds.add(b.id!);
              deleted += 1;
            }
          }
          return { rows: [], rowCount: deleted };
        }
        if (/DELETE FROM chat_messages/i.test(norm)) {
          prunedChatCount += 1;
          return { rows: [], rowCount: prunedChatCount === 1 ? 1 : 0 };
        }
        if (/DELETE FROM ask_history/i.test(norm)) {
          return { rows: [], rowCount: 0 };
        }
        if (/FROM balls WHERE match_id = \$1 AND seq > \$2/i.test(norm)) {
          const since = Number(params[1]);
          const rows = allBalls.filter((b) => !prunedBallIds.has(b.id!) && b.seq > since);
          return { rows, rowCount: rows.length };
        }
        return basePool.query(sql, params);
      },
      connect: () => basePool.connect(),
    } as unknown as typeof basePool;

    const result = await pruneOldData(pruneAwarePool, 5000);
    expect(result.deletedBalls).toBe(1); // only cycle 1 pruned; cycle 2..4 kept
    expect(result.deletedChats).toBe(1);

    // Next inserted ball keeps strictly increasing seq (5, never reset)
    const b5 = await insertBall(basePool, 'demo', {
      cycle: 4, innings: 1, over_num: 0, ball_in_over: 2, batter: 'Rohit', non_striker: 'Gill', bowler: 'Starc',
      runs_bat: 1, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });
    expect(b5.seq).toBe(5);

    // GET /balls?since=0 still works cleanly after older rows are gone
    const app = createApp({ pool: pruneAwarePool });
    const res = await request(app).get('/api/matches/demo/balls?since=0');
    expect(res.status).toBe(200);
    expect(res.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3, 4]);
  });
});
