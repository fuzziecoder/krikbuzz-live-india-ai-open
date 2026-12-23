import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type { Pool } from 'pg';
import { AppError } from '../errors';
import { createUser, findUserByEmail } from '../repositories/usersRepository';
import type { AuthResponse, AuthUser, UserRole } from '../shared/types';

const BCRYPT_COST = 12;
const TOKEN_TTL = '7d';

export interface JwtPayloadShape {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

export function createAuthService(pool: Pool, jwtSecret: string) {
  function signToken(user: AuthUser): string {
    const payload: JwtPayloadShape = {
      sub: String(user.id),
      email: user.email,
      name: user.name,
      role: user.role,
    };
    return jwt.sign(payload, jwtSecret, { algorithm: 'HS256', expiresIn: TOKEN_TTL });
  }

  return {
    async signup(input: { email: string; password: string; name: string }): Promise<AuthResponse> {
      const normalizedEmail = input.email.trim().toLowerCase();
      const existing = await findUserByEmail(pool, normalizedEmail);
      if (existing) {
        throw new AppError(409, 'EMAIL_EXISTS', 'Email already registered');
      }

      const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
      // Role is never accepted from signup input; every new signup is a fan.
      const user = await createUser(pool, {
        email: normalizedEmail,
        passwordHash,
        name: input.name.trim(),
        role: 'fan',
      });

      return { token: signToken(user), user };
    },

    async login(input: { email: string; password: string }): Promise<AuthResponse> {
      const normalizedEmail = input.email.trim().toLowerCase();
      const userRow = await findUserByEmail(pool, normalizedEmail);
      if (!userRow) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'invalid credentials');
      }

      const match = await bcrypt.compare(input.password, userRow.password_hash);
      if (!match) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'invalid credentials');
      }

      const user: AuthUser = {
        id: userRow.id,
        email: userRow.email,
        name: userRow.name,
        role: userRow.role,
      };
      return { token: signToken(user), user };
    },

    verifyToken(token: string): AuthUser {
      try {
        const decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }) as JwtPayloadShape;
        const id = Number(decoded.sub);
        if (!Number.isInteger(id) || !decoded.email || (decoded.role !== 'fan' && decoded.role !== 'admin')) {
          throw new AppError(401, 'UNAUTHORIZED', 'Invalid token');
        }
        return {
          id,
          email: decoded.email,
          name: decoded.name ?? '',
          role: decoded.role,
        };
      } catch {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token');
      }
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
