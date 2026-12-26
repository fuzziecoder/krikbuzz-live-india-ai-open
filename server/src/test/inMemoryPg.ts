import type { Pool, PoolClient, QueryResult } from 'pg';
import type { AuthUser, Ball, Match, Prediction, PredictionBucket, UserRole } from '../shared/types';

interface CounterRow {
  match_id: string;
  last_seq: number;
}

interface UserRecord extends AuthUser {
  password_hash: string;
  created_at: string;
}

/**
 * Lightweight in-memory Postgres Pool double for deterministic unit/integration tests
 * when a live Postgres instance is not running. Enforces async row-level locking on
 * `SELECT ... FOR UPDATE` inside transactions so concurrency tests exercise real contention.
 */
export function createInMemoryPool(): Pool {
  const matches = new Map<string, Match>();
  const counters = new Map<string, CounterRow>();
  const balls: Ball[] = [];
  const users: UserRecord[] = [];
  const predictions: Array<Prediction & { is_settled: boolean }> = [];
  const chatMessages: Array<{
    id: number;
    match_id: string;
    user_id: number;
    message: string;
    created_at: string;
  }> = [];
  const askHistory: Array<{
    id: number;
    match_id: string;
    user_id: number | null;
    session_id: string;
    question: string;
    answer: string;
    source: 'llm' | 'template';
    created_at: string;
  }> = [];
  const advisoryLocks = new Set<string>();
  let nextBallId = 1;
  let nextUserId = 1;
  let nextPredictionId = 1;
  let nextChatId = 1;
  let nextAskId = 1;

  // Per-match async mutex queue to model FOR UPDATE row locks.
  const matchLocks = new Map<string, Promise<void>>();
  const matchLockResolvers = new Map<string, () => void>();

  const seedDemo = () => {
    matches.set('demo', {
      id: 'demo',
      title: 'India vs Australia — Live T20',
      team_a: 'IND',
      team_b: 'AUS',
      status: 'live',
      overs_limit: 20,
      created_at: new Date().toISOString(),
    });
    counters.set('demo', { match_id: 'demo', last_seq: 0 });
  };
  seedDemo();

  async function acquireLock(key: string): Promise<() => void> {
    while (matchLocks.has(key)) {
      await matchLocks.get(key);
    }
    let release!: () => void;
    const lockPromise = new Promise<void>((resolve) => {
      release = () => {
        matchLocks.delete(key);
        matchLockResolvers.delete(key);
        resolve();
      };
    });
    matchLocks.set(key, lockPromise);
    matchLockResolvers.set(key, release);
    return release;
  }

  async function executeQuery(
    sql: string,
    params: unknown[] = [],
    heldReleases?: Array<() => void>,
  ): Promise<QueryResult<any>> {
    // Yield a microtask so concurrent callers interleave realistically.
    await Promise.resolve();
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (/^BEGIN$/i.test(normalized)) {
      return { rows: [], rowCount: 0 } as unknown as QueryResult;
    }

    if (/^(COMMIT|ROLLBACK)$/i.test(normalized)) {
      if (heldReleases) {
        while (heldReleases.length > 0) {
          const rel = heldReleases.pop();
          rel?.();
        }
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult;
    }

    if (/^SELECT .+ FROM matches ORDER BY created_at ASC$/i.test(normalized)) {
      const rows = Array.from(matches.values());
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^SELECT .+ FROM matches WHERE id = \$1$/i.test(normalized)) {
      const match = matches.get(String(params[0]));
      const rows = match ? [match] : [];
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^SELECT last_seq FROM match_seq_counters WHERE match_id = \$1 FOR UPDATE$/i.test(normalized)) {
      const matchId = String(params[0]);
      if (heldReleases) {
        const rel = await acquireLock(matchId);
        heldReleases.push(rel);
      }
      const row = counters.get(matchId);
      const rows = row ? [{ last_seq: row.last_seq }] : [];
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^UPDATE match_seq_counters SET last_seq = \$1 WHERE match_id = \$2$/i.test(normalized)) {
      const nextSeq = Number(params[0]);
      const matchId = String(params[1]);
      const row = counters.get(matchId);
      if (row) {
        row.last_seq = nextSeq;
      }
      return { rows: [], rowCount: row ? 1 : 0 } as unknown as QueryResult;
    }

    if (/^INSERT INTO balls /i.test(normalized)) {
      const [
        match_id,
        seq,
        cycle,
        innings,
        over_num,
        ball_in_over,
        batter,
        non_striker,
        bowler,
        runs_bat,
        runs_extras,
        extra_type,
        is_wicket,
        wicket_kind,
        dismissed_batter,
        commentary,
      ] = params as [
        string,
        number,
        number,
        1 | 2,
        number,
        number,
        string,
        string,
        string,
        number,
        number,
        Ball['extra_type'],
        boolean,
        string | null,
        string | null,
        string | null,
      ];

      if (balls.some((b) => b.match_id === match_id && b.seq === seq)) {
        throw new Error(`duplicate key value violates unique constraint "balls_match_id_seq_key"`);
      }

      const inserted: Ball = {
        id: nextBallId++,
        match_id,
        seq,
        cycle: cycle ?? 1,
        innings,
        over_num,
        ball_in_over,
        batter,
        non_striker,
        bowler,
        runs_bat,
        runs_extras,
        extra_type,
        is_wicket,
        wicket_kind,
        dismissed_batter,
        commentary,
        created_at: new Date().toISOString(),
      };
      balls.push(inserted);
      return { rows: [inserted], rowCount: 1 } as unknown as QueryResult;
    }

    if (/^SELECT .+ FROM balls WHERE match_id = \$1 AND seq > \$2 ORDER BY seq ASC$/i.test(normalized)) {
      const matchId = String(params[0]);
      const since = Number(params[1]);
      const rows = balls
        .filter((b) => b.match_id === matchId && b.seq > since)
        .sort((a, b) => a.seq - b.seq);
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^SELECT cycle, innings FROM balls WHERE match_id = \$1 ORDER BY seq DESC LIMIT 1$/i.test(normalized)) {
      const matchId = String(params[0]);
      const matchBalls = balls
        .filter((b) => b.match_id === matchId)
        .sort((a, b) => b.seq - a.seq);
      const rows =
        matchBalls.length > 0
          ? [{ cycle: matchBalls[0].cycle ?? 1, innings: matchBalls[0].innings }]
          : [];
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^SELECT .+ FROM balls WHERE match_id = \$1 AND cycle = \$2 AND innings = \$3 ORDER BY seq ASC$/i.test(normalized)) {
      const matchId = String(params[0]);
      const cycle = Number(params[1]);
      const innings = Number(params[2]);
      const rows = balls
        .filter((b) => b.match_id === matchId && (b.cycle ?? 1) === cycle && b.innings === innings)
        .sort((a, b) => a.seq - b.seq);
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^SELECT .+ FROM balls WHERE match_id = \$1 AND cycle = \$2 AND innings = 1 ORDER BY seq ASC$/i.test(normalized)) {
      const matchId = String(params[0]);
      const cycle = Number(params[1]);
      const rows = balls
        .filter((b) => b.match_id === matchId && (b.cycle ?? 1) === cycle && b.innings === 1)
        .sort((a, b) => a.seq - b.seq);
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^SELECT COALESCE\(MAX\(cycle\), 0\)::int AS max_cycle FROM balls WHERE match_id = \$1$/i.test(normalized)) {
      const matchId = String(params[0]);
      const matchBalls = balls.filter((b) => b.match_id === matchId);
      const maxCycle = matchBalls.reduce((max, b) => Math.max(max, b.cycle ?? 1), 0);
      return { rows: [{ max_cycle: maxCycle }], rowCount: 1 } as unknown as QueryResult;
    }

    if (/^SELECT .+ FROM users WHERE email = \$1$/i.test(normalized)) {
      const email = String(params[0]);
      const found = users.find((u) => u.email === email);
      const rows = found ? [found] : [];
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^INSERT INTO users /i.test(normalized)) {
      const [email, password_hash, name, role] = params as [string, string, string, UserRole];
      if (users.some((u) => u.email === email)) {
        const err = new Error('duplicate key value violates unique constraint "users_email_key"') as Error & {
          code?: string;
        };
        err.code = '23505';
        throw err;
      }
      const user: UserRecord = {
        id: nextUserId++,
        email,
        password_hash,
        name,
        role,
        created_at: new Date().toISOString(),
      };
      users.push(user);
      return {
        rows: [{ id: user.id, email: user.email, name: user.name, role: user.role }],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    if (/^SELECT pg_try_advisory_lock\(hashtext\(\$1\)\) AS acquired$/i.test(normalized)) {
      const key = String(params[0]);
      if (advisoryLocks.has(key)) {
        return { rows: [{ acquired: false }], rowCount: 1 } as unknown as QueryResult;
      }
      advisoryLocks.add(key);
      return { rows: [{ acquired: true }], rowCount: 1 } as unknown as QueryResult;
    }

    if (/^SELECT pg_advisory_unlock\(hashtext\(\$1\)\)$/i.test(normalized)) {
      const key = String(params[0]);
      advisoryLocks.delete(key);
      return { rows: [{ pg_advisory_unlock: true }], rowCount: 1 } as unknown as QueryResult;
    }

    if (/^INSERT INTO predictions /i.test(normalized)) {
      const [user_id, match_id, innings, over_num, bucket] = params as [
        number,
        string,
        1 | 2,
        number,
        PredictionBucket,
      ];
      if (
        predictions.some(
          (p) =>
            p.user_id === user_id &&
            p.match_id === match_id &&
            p.innings === innings &&
            p.over_num === over_num,
        )
      ) {
        const err = new Error('duplicate key value violates unique constraint') as Error & {
          code?: string;
        };
        err.code = '23505';
        throw err;
      }
      const pred: Prediction & { is_settled: boolean } = {
        id: nextPredictionId++,
        user_id,
        match_id,
        innings,
        over_num,
        bucket,
        points_awarded: 0,
        is_settled: false,
        scored_at: null,
        created_at: new Date().toISOString(),
      };
      predictions.push(pred);
      return { rows: [pred], rowCount: 1 } as unknown as QueryResult;
    }

    if (/^SELECT id, bucket FROM predictions WHERE match_id = \$1 AND innings = \$2 AND over_num = \$3 AND scored_at IS NULL FOR UPDATE$/i.test(normalized)) {
      const [matchId, innings, overNum] = params as [string, number, number];
      const rows = predictions
        .filter((p) => p.match_id === matchId && p.innings === innings && p.over_num === overNum && p.scored_at === null)
        .map((p) => ({ id: p.id, bucket: p.bucket }));
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^UPDATE predictions SET points_awarded = \$1, is_settled = TRUE, scored_at = NOW\(\) WHERE id = \$2$/i.test(normalized)) {
      const [points, id] = params as [number, number];
      const target = predictions.find((p) => p.id === id);
      if (target) {
        target.points_awarded = points;
        target.is_settled = true;
        target.scored_at = new Date().toISOString();
      }
      return { rows: [], rowCount: target ? 1 : 0 } as unknown as QueryResult;
    }

    if (/^SELECT p\.user_id, u\.name, COALESCE\(SUM\(p\.points_awarded\), 0\) AS points FROM predictions p JOIN users u/i.test(normalized)) {
      const matchId = String(params[0]);
      const totals = new Map<number, { user_id: number; name: string; points: number }>();
      for (const p of predictions) {
        if (p.match_id !== matchId) continue;
        const user = users.find((u) => u.id === p.user_id);
        const existing = totals.get(p.user_id) ?? {
          user_id: p.user_id,
          name: user?.name ?? `User ${p.user_id}`,
          points: 0,
        };
        existing.points += p.points_awarded;
        totals.set(p.user_id, existing);
      }
      const rows = Array.from(totals.values()).sort(
        (a, b) => b.points - a.points || a.user_id - b.user_id,
      );
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^UPDATE balls SET commentary = \$1, commentary_source = \$2 WHERE match_id = \$3 AND seq = \$4$/i.test(normalized)) {
      const [commentary, source, matchId, seq] = params as [
        string,
        'llm' | 'template',
        string,
        number,
      ];
      const ball = balls.find((b) => b.match_id === matchId && b.seq === seq);
      if (ball) {
        ball.commentary = commentary;
        ball.commentary_source = source;
      }
      return { rows: [], rowCount: ball ? 1 : 0 } as unknown as QueryResult;
    }

    if (/^INSERT INTO chat_messages /i.test(normalized)) {
      const [match_id, user_id, message] = params as [string, number, string];
      const row = {
        id: nextChatId++,
        match_id,
        user_id,
        message,
        created_at: new Date().toISOString(),
      };
      chatMessages.push(row);
      return { rows: [row], rowCount: 1 } as unknown as QueryResult;
    }

    if (/FROM chat_messages c JOIN users u/i.test(normalized)) {
      const matchId = String(params[0]);
      const limit = Number(params[1]);
      const rows = chatMessages
        .filter((c) => c.match_id === matchId)
        .slice(-limit)
        .map((c) => {
          const u = users.find((usr) => usr.id === c.user_id);
          return {
            id: c.id,
            match_id: c.match_id,
            user_id: c.user_id,
            user_name: u?.name || u?.email || `User ${c.user_id}`,
            message: c.message,
            created_at: c.created_at,
          };
        });
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (/^INSERT INTO ask_history /i.test(normalized)) {
      const [match_id, user_id, session_id, question, answer, source] = params as [
        string,
        number | null,
        string,
        string,
        string,
        'llm' | 'template',
      ];
      const row = {
        id: nextAskId++,
        match_id,
        user_id,
        session_id,
        question,
        answer,
        source,
        created_at: new Date().toISOString(),
      };
      askHistory.push(row);
      return { rows: [row], rowCount: 1 } as unknown as QueryResult;
    }

    if (/FROM ask_history WHERE match_id = \$1/i.test(normalized)) {
      const matchId = String(params[0]);
      const hasUser = params.length === 4;
      const userId = hasUser ? Number(params[1]) : null;
      const sessionId = String(hasUser ? params[2] : params[1]);
      const limit = Number(hasUser ? params[3] : params[2]);

      const rows = askHistory
        .filter((a) => {
          if (a.match_id !== matchId) return false;
          if (userId !== null) return a.user_id === userId || a.session_id === sessionId;
          return a.session_id === sessionId;
        })
        .slice(-limit);
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    throw new Error(`Unsupported query in inMemoryPg: ${normalized}`);
  }

  const fakePool = {
    query: (sql: string, params?: unknown[]) => executeQuery(sql, params),
    connect: async (): Promise<PoolClient> => {
      const heldReleases: Array<() => void> = [];
      return {
        query: (sql: string, params?: unknown[]) => executeQuery(sql, params, heldReleases),
        release: () => {
          while (heldReleases.length > 0) {
            heldReleases.pop()?.();
          }
        },
      } as unknown as PoolClient;
    },
    end: async () => undefined,
  };

  return fakePool as unknown as Pool;
}
