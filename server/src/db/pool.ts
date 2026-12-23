import { Pool } from 'pg';
import { config } from '../config';

export function buildPoolConfig(connectionString: string) {
  const isLocal =
    connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

  return {
    connectionString,
    // Neon requires TLS; keep local Postgres usable without TLS.
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  };
}

export const pool = new Pool(buildPoolConfig(config.DATABASE_URL));
