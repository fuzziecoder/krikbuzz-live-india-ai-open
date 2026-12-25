import { Pool } from '../server/node_modules/pg';
import { config } from '../server/src/config';
import { buildPoolConfig } from '../server/src/db/pool';

async function main() {
  const pool = new Pool(buildPoolConfig(config.DATABASE_URL, 1));
  try {
    const verRes = await pool.query<{ version: string }>('SELECT version()');
    console.log('Connected: yes');
    console.log('Server version:', verRes.rows[0]?.version ?? 'unknown');

    const migRes = await pool.query<{ filename: string }>(
      'SELECT filename FROM migrations ORDER BY id ASC',
    );
    console.log(
      'Applied migrations:',
      migRes.rows.map((r) => r.filename),
    );

    const lockRes = await pool.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext('dbcheck:demo')) AS acquired",
    );
    const acquired = Boolean(lockRes.rows[0]?.acquired);
    console.log('Advisory lock acquired:', acquired ? 'yes' : 'no');
    if (acquired) {
      await pool.query("SELECT pg_advisory_unlock(hashtext('dbcheck:demo'))");
    }

    const countRes = await pool.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM balls');
    console.log('Balls row count:', countRes.rows[0]?.count ?? 0);
  } catch (err) {
    console.log('Connected: no');
    console.error('Error:', err instanceof Error ? err.message : 'Connection failed');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main();
