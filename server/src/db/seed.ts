import bcrypt from 'bcrypt';
import type { Pool } from 'pg';
import type { AppConfig } from '../config';
import { logger } from '../logger';

const BCRYPT_ROUNDS = 10;

export async function seedDatabase(pool: Pool, cfg: AppConfig): Promise<void> {
  await pool.query(
    `INSERT INTO matches (id, title, team_a, team_b, status, overs_limit)
     VALUES ('demo', 'India vs Australia — Live T20', 'IND', 'AUS', 'live', 20)
     ON CONFLICT (id) DO NOTHING`,
  );

  await pool.query(
    `INSERT INTO match_seq_counters (match_id, last_seq)
     VALUES ('demo', 0)
     ON CONFLICT (match_id) DO NOTHING`,
  );

  const existingAdmin = await pool.query<{ id: number }>(
    'SELECT id FROM users WHERE email = $1',
    [cfg.ADMIN_EMAIL],
  );

  if (existingAdmin.rowCount === 0) {
    const passwordHash = await bcrypt.hash(cfg.ADMIN_PASSWORD, BCRYPT_ROUNDS);
    await pool.query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, 'Admin', 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [cfg.ADMIN_EMAIL, passwordHash],
    );
    logger.info({ email: cfg.ADMIN_EMAIL }, 'Seeded admin user');
  }
}
