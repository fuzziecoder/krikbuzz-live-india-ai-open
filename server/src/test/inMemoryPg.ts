import type { Pool, PoolClient, QueryResult } from 'pg';
import type { AuthUser, Ball, Match, UserRole } from '../shared/types';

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
  const advisoryLocks = new Set<string>();
  let nextBallId = 1;
  let nextUserId = 1;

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
