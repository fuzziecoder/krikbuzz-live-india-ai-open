import type { Pool } from 'pg';
import { AppError } from '../errors';
import { getBallsSince } from '../repositories/ballsRepository';
import { findMatchById, listMatches } from '../repositories/matchesRepository';

export function createMatchesService(pool: Pool) {
  return {
    async listMatches() {
      return listMatches(pool);
    },

    async getBallsSince(matchId: string, since: number) {
      const match = await findMatchById(pool, matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
      }
      return getBallsSince(pool, matchId, since);
    },
  };
}

export type MatchesService = ReturnType<typeof createMatchesService>;
