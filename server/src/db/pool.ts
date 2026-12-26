import { Pool } from 'pg';
import { config } from '../config';
import { logger } from '../logger';

export function sanitizeDatabaseUrl(connectionString: string): {
  sanitizedUrl: string;
  isLocal: boolean;
  port: string;
} {
  try {
    const url = new URL(connectionString);
    url.searchParams.delete('sslmode');
    url.searchParams.delete('channel_binding');
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    return { sanitizedUrl: url.toString(), isLocal, port: url.port };
  } catch {
    const isLocal =
      connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
    return { sanitizedUrl: connectionString, isLocal, port: '' };
  }
}

export function buildPoolConfig(connectionString: string, max = config.DB_POOL_MAX) {
  const { sanitizedUrl, isLocal } = sanitizeDatabaseUrl(connectionString);

  return {
    connectionString: sanitizedUrl,
    // Keep TLS enabled for Supabase/cloud Postgres while avoiding self-signed CA errors.
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 25_000,
  };
}

export const pool = new Pool(buildPoolConfig(config.DATABASE_URL));

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected Postgres pool error');
});
