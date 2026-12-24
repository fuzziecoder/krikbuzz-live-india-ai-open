import type { Pool } from 'pg';
import { computeScoreboard } from '../domain/scoreboard';
import { AppError } from '../errors';
import { getBallsSince, getCurrentInningsBalls } from '../repositories/ballsRepository';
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

    async getScoreboard(matchId: string) {
      const match = await findMatchById(pool, matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
      }
      const { balls, innings1Balls } = await getCurrentInningsBalls(pool, matchId);
      return computeScoreboard([...innings1Balls, ...balls]);
    },
  };
}

export type MatchesService = ReturnType<typeof createMatchesService>;
