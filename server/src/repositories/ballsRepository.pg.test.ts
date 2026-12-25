import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { runMigrations } from '../db/migrate';
import { buildPoolConfig } from '../db/pool';
import { seedDatabase } from '../db/seed';
import { insertBall, type NewBallInput } from './ballsRepository';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  console.info('[ballsRepository.pg.test] Skipping: TEST_DATABASE_URL is not set.');
}

function makeBallInput(overrides: Partial<NewBallInput> = {}): NewBallInput {
  return {
    innings: 1,
    over_num: 0,
    ball_in_over: 1,
    batter: 'Rohit',
    non_striker: 'Gill',
    bowler: 'Starc',
    runs_bat: 1,
    runs_extras: 0,
    extra_type: null,
    is_wicket: false,
    wicket_kind: null,
    dismissed_batter: null,
    commentary: null,
    ...overrides,
  };
}

describe.skipIf(!testDatabaseUrl)(
  'ballsRepository real Postgres integration (TEST_DATABASE_URL)',
  () => {
    const pgPool = testDatabaseUrl ? new Pool(buildPoolConfig(testDatabaseUrl)) : null;

    afterAll(async () => {
      if (pgPool) {
        await pgPool.end();
      }
    });

    it('applies migrations 001-006 twice cleanly on empty schema, seeds idempotently, and allocates seqs 1..50 across 50 concurrent insertBall calls', async () => {
      if (!pgPool) return;

      await pgPool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      const firstRun = await runMigrations(pgPool);
      expect(firstRun.length).toBeGreaterThanOrEqual(6);
      const secondRun = await runMigrations(pgPool);
      expect(secondRun).toEqual([]);

      await seedDatabase(pgPool, config);
      await seedDatabase(pgPool, config);

      const inserted = await Promise.all(
        Array.from({ length: 50 }, (_, idx) =>
          insertBall(
            pgPool,
            'demo',
            makeBallInput({ ball_in_over: (idx % 6) + 1, runs_bat: idx % 7 }),
          ),
        ),
      );

      const seqs = inserted.map((b) => b.seq).sort((a, b) => a - b);
      expect(seqs).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    }, 30000);
  },
);
