import type { Pool } from 'pg';
import { computeOverRuns, getPredictionWindow } from '../domain/predictions';
import { AppError } from '../errors';
import { getBallsSince } from '../repositories/ballsRepository';
import { findMatchById } from '../repositories/matchesRepository';
import {
  createPrediction,
  getLeaderboard,
  settleOverPredictions,
} from '../repositories/predictionsRepository';
import type { Ball, PredictionBucket, WsServerMessage } from '../shared/types';

export interface PredictionsBroadcaster {
  broadcast(matchId: string, message: WsServerMessage): Promise<void>;
}

export function createPredictionsService(pool: Pool, broadcaster?: PredictionsBroadcaster) {
  return {
    async submitPrediction(input: {
      userId: number;
      matchId: string;
      innings: 1 | 2;
      over: number;
      bucket: PredictionBucket;
    }) {
      const match = await findMatchById(pool, input.matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${input.matchId}' not found`);
      }

      const balls = await getBallsSince(pool, input.matchId, 0);
      const win = getPredictionWindow(balls);

      if (input.innings === win.innings && input.over <= win.currentOver) {
        throw new AppError(409, 'PREDICTION_LOCKED', `Over ${input.over} is already locked`);
      }
      if (input.innings !== win.innings || input.over !== win.openOver) {
        throw new AppError(
          400,
          'INVALID_OVER',
          `Predictions are currently open only for innings ${win.innings}, over ${win.openOver}`,
        );
      }

      return createPrediction(pool, input);
    },

    async getLeaderboard(matchId: string) {
      const match = await findMatchById(pool, matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
      }
      return getLeaderboard(pool, matchId);
    },

    /** Checks if the ball completed its over (6 legal balls) and settles predictions if so. */
    async processBallForScoring(ball: Ball): Promise<void> {
      if (ball.extra_type === 'wide' || ball.extra_type === 'noball') {
        return;
      }

      const balls = await getBallsSince(pool, ball.match_id, 0);
      const legalInOver = balls.filter(
        (b) =>
          b.innings === ball.innings &&
          b.over_num === ball.over_num &&
          b.extra_type !== 'wide' &&
          b.extra_type !== 'noball',
      ).length;

      if (legalInOver < 6) {
        return;
      }

      const actualRuns = computeOverRuns(balls, ball.innings, ball.over_num);
      const settledCount = await settleOverPredictions(pool, {
        matchId: ball.match_id,
        innings: ball.innings,
        over: ball.over_num,
        actualRuns,
      });

      if (broadcaster && settledCount > 0) {
        await broadcaster.broadcast(ball.match_id, {
          type: 'prediction_scored',
          innings: ball.innings,
          over: ball.over_num,
          actualRuns,
        });
        const entries = await getLeaderboard(pool, ball.match_id);
        await broadcaster.broadcast(ball.match_id, {
          type: 'leaderboard',
          matchId: ball.match_id,
          entries,
        });
      }
    },
  };
}

export type PredictionsService = ReturnType<typeof createPredictionsService>;
