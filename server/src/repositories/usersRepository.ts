import { AppError } from '../errors';
import type { AuthUser, UserRole } from '../shared/types';
import type { Queryable } from './matchesRepository';

export interface UserRow extends AuthUser {
  password_hash: string;
  created_at?: string;
}

export async function findUserByEmail(db: Queryable, email: string): Promise<UserRow | null> {
  const res = await db.query<UserRow>(
    `SELECT id, email, password_hash, name, role, created_at
     FROM users
     WHERE email = $1`,
    [email],
  );
  return res.rows[0] ?? null;
}

export async function createUser(
  db: Queryable,
  data: { email: string; passwordHash: string; name: string; role: UserRole },
): Promise<AuthUser> {
  try {
    const res = await db.query<AuthUser>(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, name, role`,
      [data.email, data.passwordHash, data.name, data.role],
    );
    return res.rows[0];
  } catch (err: unknown) {
    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '23505' || pgErr.message?.includes('unique constraint')) {
      throw new AppError(409, 'EMAIL_EXISTS', 'Email already registered');
    }
    throw err;
  }
}
